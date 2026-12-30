#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""抖音纯执行器 Worker（N41）：只负责调用 rpa_actions 与 Local Connector Protocol 通信。

严禁在本模块构造 Prompt 或调用 LLM；所有决策逻辑归位 core/brain/douyin-decision.mjs。
"""
import argparse
import asyncio
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import rpa_actions


class ConnectorClient:
    def __init__(self, platform: str = "douyin", base_url: str = "", token: str = "", token_file: str = ""):
        self.platform = platform
        self.base_url = (base_url or os.environ.get("FEIYU_CONNECTOR_URL") or "http://127.0.0.1:3080").rstrip("/")
        self.token = token or os.environ.get("FEIYU_CONNECTOR_TOKEN") or ""
        data_dir = os.environ.get("FEIYU_DATA_DIR") or ""
        default_tf = os.path.join(data_dir, ".connector-token") if data_dir else ""
        self.token_file = token_file or os.environ.get("FEIYU_CONNECTOR_TOKEN_FILE") or default_tf

    def _reload_token(self) -> bool:
        if not self.token_file or not os.path.exists(self.token_file):
            return False
        try:
            fresh = Path(self.token_file).read_text(encoding="utf-8").strip()
        except OSError:
            return False
        if fresh and fresh != self.token:
            self.token = fresh
            return True
        return False

    def enabled(self) -> bool:
        return bool(self.token)

    def _req(self, method: str, path: str, payload=None, timeout: float = 10.0, _retried: bool = False):
        headers = {"X-Feiyu-Connector-Token": self.token}
        data = None
        if payload is not None:
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as exc:
            if exc.code == 403 and not _retried and self._reload_token():
                return self._req(method, path, payload=payload, timeout=timeout, _retried=True)
            raise

    def post_inbound(self, event: dict):
        if not self.enabled():
            return None
        return self._req("POST", "/dsh-feiyu/api/connector/inbound", {
            "platform": self.platform,
            "event_id": str(event.get("event_id") or ""),
            "kind": str(event.get("kind") or "message"),
            "sender": event.get("sender") or "",
            "content": event.get("content") or "",
            "media": event.get("media") if isinstance(event.get("media"), list) else [],
            "ts": event.get("ts") or int(time.time() * 1000),
            "raw_ref": event.get("raw_ref"),
        })

    def poll_outbox(self, limit: int = 5):
        if not self.enabled():
            return []
        qs = urllib.parse.urlencode({"platform": self.platform, "limit": max(1, min(20, int(limit)))})
        res = self._req("GET", f"/dsh-feiyu/api/connector/outbox?{qs}")
        return res.get("items") or []

    def ack_outbox(self, item_id: str, ok: bool, external_msg_id: str = "", error: str = ""):
        if not self.enabled():
            return None
        return self._req("POST", "/dsh-feiyu/api/connector/outbox/ack", {
            "id": str(item_id),
            "ok": bool(ok),
            "external_msg_id": str(external_msg_id or ""),
            "error": str(error or "")[:500],
        })

    def send_heartbeat(self, state: str, account: str = "", last_error: str = ""):
        if not self.enabled():
            return None
        return self._req("POST", "/dsh-feiyu/api/connector/heartbeat", {
            "platform": self.platform,
            "pid": os.getpid(),
            "state": str(state or "running"),
            "account": str(account or ""),
            "last_error": str(last_error or "")[:300],
        })


def _load_cfg() -> dict:
    cfg_path = os.environ.get("FEIYU_CONFIG") or str(Path.home() / ".dsh" / "feiyu.config.json")
    try:
        return json.loads(Path(cfg_path).read_text(encoding="utf-8-sig"))
    except Exception:
        return {}


async def _dispatch_outbox_item(item: dict, cfg: dict, cookie_file: str, headless: bool) -> tuple[bool, str]:
    dy = cfg.get("douyin") or {}
    text = str(item.get("editedText") or item.get("draftText") or item.get("finalText") or "").strip()
    target = str(item.get("targetId") or "").strip()
    if not text:
        return False, "empty_text"
    try:
        if target.startswith("douyin-comment:") or item.get("kind") == "comment":
            vid = target.split(":", 1)[1] if ":" in target else target
            rc = await rpa_actions.cmd_comment(cookie_file, vid, text, dry=False, use_cdp=not headless)
            return rc == 0, "" if rc == 0 else f"comment_rc_{rc}"
        sec_uid = target.split(":", 1)[1] if target.startswith("douyin-dm:") else str((dy.get("owner") or {}).get("sec_uid") or "")
        name = str((dy.get("owner") or {}).get("name") or "")
        if not sec_uid:
            return False, "missing_sec_uid"
        rc = await rpa_actions.cmd_dm_send(cookie_file, sec_uid, text, dry=False, use_cdp=not headless, name=name, headless=headless)
        return rc == 0, "" if rc == 0 else f"dm_send_rc_{rc}"
    except Exception as exc:
        return False, str(exc)[:300]


async def run_worker(poll_sec: int = 30, once: bool = False):
    client = ConnectorClient(platform="douyin")
    last_hb = 0.0
    last_err = ""
    while True:
        cfg = _load_cfg()
        dy = cfg.get("douyin") or {}
        cookie_file = str(dy.get("cookie") or rpa_actions.DEFAULT_COOKIE)
        headless = bool((dy.get("watch") or {}).get("silent") or (dy.get("dm") or {}).get("headless"))
        owner = dy.get("owner") or {}
        sec_uid = str(owner.get("sec_uid") or "").strip()
        name = str(owner.get("name") or "").strip()

        now = time.time()
        if client.enabled() and now - last_hb >= 30:
            try:
                client.send_heartbeat("running", account=name, last_error=last_err)
                last_hb = now
            except Exception as exc:
                rpa_actions.log(f"[douyin-worker] heartbeat failed: {exc}")

        if client.enabled() and sec_uid:
            try:
                items = client.poll_outbox(limit=5)
                for item in items:
                    item_id = str(item.get("id") or "")
                    if not item_id:
                        continue
                    ok, err = await _dispatch_outbox_item(item, cfg, cookie_file, headless)
                    client.ack_outbox(item_id, ok, error=err)
                    last_err = err
            except Exception as exc:
                last_err = str(exc)[:200]
                rpa_actions.log(f"[douyin-worker] outbox error: {last_err}")

            # 采集最新入站私信上报给 core 决策层
            try:
                tmp_out = str(Path.home() / ".feiyu-ai" / "douyin-dm-latest.json")
                rc = await rpa_actions.cmd_dm_read(cookie_file, sec_uid, 10, tmp_out, name=name, headless=headless)
                if rc == 0 and Path(tmp_out).exists():
                    data = json.loads(Path(tmp_out).read_text(encoding="utf-8"))
                    for msg in (data.get("messages") or []):
                        if msg.get("dir") != "in":
                            continue
                        content = str(msg.get("text") or "").strip()
                        if not content and not msg.get("img") and not msg.get("shot"):
                            continue
                        digest = hashlib.sha1(f"{sec_uid}|{content}|{msg.get('img') or ''}|{msg.get('shot') or ''}".encode("utf-8")).hexdigest()[:16]
                        client.post_inbound({
                            "event_id": f"douyin-dm:{digest}",
                            "kind": "dm",
                            "sender": name or sec_uid,
                            "content": content,
                            "media": [m for m in [msg.get("img"), msg.get("shot")] if m],
                            "ts": int(time.time() * 1000),
                            "raw_ref": {"sec_uid": sec_uid, "fresh": msg.get("fresh") is True},
                        })
            except Exception as exc:
                last_err = str(exc)[:200]
                rpa_actions.log(f"[douyin-worker] inbound error: {last_err}")

        if once:
            break
        await asyncio.sleep(max(10, int(poll_sec)))


def main():
    p = argparse.ArgumentParser(description="Douyin Local Connector Worker")
    p.add_argument("--poll-sec", type=int, default=30)
    p.add_argument("--once", action="store_true")
    args = p.parse_args()
    asyncio.run(run_worker(poll_sec=args.poll_sec, once=args.once))


if __name__ == "__main__":
    main()
