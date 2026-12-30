#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Local Connector Protocol client for WeChat (stdlib urllib only)."""
import json
import os
import urllib.error
import urllib.parse
import urllib.request


class ConnectorClient:
    def __init__(self, platform: str = "wechat", base_url: str = "", token: str = "", token_file: str = ""):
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
            with open(self.token_file, "r", encoding="utf-8") as fh:
                fresh = fh.read().strip()
        except OSError:
            return False
        if fresh and fresh != self.token:
            self.token = fresh
            return True
        return False

    def _request(self, method: str, path: str, payload=None, timeout: float = 8.0, _retried: bool = False):
        url = f"{self.base_url}{path}"
        headers = {"X-Feiyu-Connector-Token": self.token}
        data = None
        if payload is not None:
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as exc:
            if exc.code == 403 and not _retried and self._reload_token():
                return self._request(method, path, payload=payload, timeout=timeout, _retried=True)
            raise

    def enabled(self) -> bool:
        return bool(self.token)

    def post_inbound(self, event: dict):
        if not self.enabled():
            return None
        body = {
            "platform": self.platform,
            "event_id": str(event.get("event_id") or ""),
            "kind": str(event.get("kind") or "message"),
            "sender": event.get("sender") or "",
            "content": event.get("content") or "",
            "media": event.get("media") if isinstance(event.get("media"), list) else [],
            "ts": event.get("ts"),
            "raw_ref": event.get("raw_ref"),
        }
        return self._request("POST", "/dsh-feiyu/api/connector/inbound", body)

    def poll_outbox(self, limit: int = 5):
        if not self.enabled():
            return []
        qs = urllib.parse.urlencode({"platform": self.platform, "limit": max(1, min(20, int(limit)))})
        res = self._request("GET", f"/dsh-feiyu/api/connector/outbox?{qs}")
        return res.get("items") or []

    def ack_outbox(self, item_id: str, ok: bool, external_msg_id: str = "", error: str = ""):
        if not self.enabled():
            return None
        return self._request("POST", "/dsh-feiyu/api/connector/outbox/ack", {
            "id": str(item_id),
            "ok": bool(ok),
            "external_msg_id": str(external_msg_id or ""),
            "error": str(error or "")[:500],
        })

    def send_heartbeat(self, state: str, account: str = "", last_error: str = ""):
        if not self.enabled():
            return None
        return self._request("POST", "/dsh-feiyu/api/connector/heartbeat", {
            "platform": self.platform,
            "pid": os.getpid(),
            "state": str(state or "running"),
            "account": str(account or ""),
            "last_error": str(last_error or "")[:300],
        })
