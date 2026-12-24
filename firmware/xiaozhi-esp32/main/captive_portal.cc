#include "captive_portal.h"

#include "config_nvs.h"

#include <esp_log.h>

namespace feiyu {

static const char* kPortalTag = "FeiyuPortal";

void CaptivePortal::SetOnConfigured(OnConfiguredCallback cb) {
    on_configured_ = std::move(cb);
}

bool CaptivePortal::HandleFormSubmit(const PortalSubmitPayload& payload) {
    if (payload.host.empty() || payload.port == 0) {
        ESP_LOGW(kPortalTag, "Rejected invalid captive portal payload");
        return false;
    }

    HostEndpointConfig cfg;
    cfg.host = payload.host;
    cfg.port = payload.port;
    cfg.ota_url = ConfigNvs::BuildOtaUrl(payload.host, payload.port);
    cfg.ws_url = ConfigNvs::BuildWsUrl(payload.host, payload.port);
    cfg.token = payload.token;

    ConfigNvs nvs;
    if (!nvs.Save(cfg)) {
        ESP_LOGE(kPortalTag, "Failed to persist host config to NVS");
        return false;
    }

    ESP_LOGI(kPortalTag, "Saved host endpoint %s:%u via Captive Portal", payload.host.c_str(), payload.port);
    if (on_configured_) {
        on_configured_(payload);
    }
    return true;
}

std::string CaptivePortal::RenderConfigHtml() const {
    return "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
           "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
           "<title>大肥鱼小智配网</title></head><body>"
           "<h2>大肥鱼宿主机配网</h2>"
           "<form method=\"POST\" action=\"/save\">"
           "<label>宿主机 IP / 域名<input name=\"host\" required placeholder=\"192.168.1.10\"></label><br>"
           "<label>网关端口<input name=\"port\" type=\"number\" value=\"8765\"></label><br>"
           "<label>配对令牌（可选）<input name=\"token\" type=\"password\"></label><br>"
           "<button type=\"submit\">保存并重连</button></form></body></html>";
}

}  // namespace feiyu
