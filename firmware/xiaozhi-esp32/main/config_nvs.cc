#include "config_nvs.h"

#include "settings.h"

namespace feiyu {

std::string ConfigNvs::BuildOtaUrl(const std::string& host, uint16_t port) {
    if (host.empty()) return "";
    return "http://" + host + ":" + std::to_string(port) + "/xiaozhi/ota/";
}

std::string ConfigNvs::BuildWsUrl(const std::string& host, uint16_t port) {
    if (host.empty()) return "";
    return "ws://" + host + ":" + std::to_string(port) + "/xiaozhi/v1/";
}

bool ConfigNvs::Load(HostEndpointConfig& out) const {
    Settings st(kNamespace, false);
    out.host = st.GetString("host", "");
    int p = st.GetInt("port", 8765);
    out.port = (p > 0 && p <= 65535) ? static_cast<uint16_t>(p) : 8765;
    out.ota_url = st.GetString("ota_url", BuildOtaUrl(out.host, out.port));
    out.ws_url = st.GetString("ws_url", BuildWsUrl(out.host, out.port));
    out.token = st.GetString("token", "");
    return out.IsValid();
}

bool ConfigNvs::Save(const HostEndpointConfig& cfg) const {
    if (!cfg.IsValid()) return false;
    Settings st(kNamespace, true);
    st.SetString("host", cfg.host);
    st.SetInt("port", static_cast<int32_t>(cfg.port));
    const std::string ota = cfg.ota_url.empty() ? BuildOtaUrl(cfg.host, cfg.port) : cfg.ota_url;
    const std::string ws = cfg.ws_url.empty() ? BuildWsUrl(cfg.host, cfg.port) : cfg.ws_url;
    st.SetString("ota_url", ota);
    st.SetString("ws_url", ws);
    if (!cfg.token.empty()) {
        st.SetString("token", cfg.token);
    }

    // 同步写入既有 wifi/ota_url 键，确保 Ota::CheckVersion 无需重烧即可优先读取
    Settings wifi_st("wifi", true);
    wifi_st.SetString("ota_url", ota);
    return true;
}

bool ConfigNvs::UpdateHostAndPort(const std::string& host, uint16_t port) const {
    if (host.empty() || port == 0) return false;
    HostEndpointConfig cfg;
    Load(cfg);
    cfg.host = host;
    cfg.port = port;
    cfg.ota_url = BuildOtaUrl(host, port);
    cfg.ws_url = BuildWsUrl(host, port);
    return Save(cfg);
}

bool ConfigNvs::Clear() const {
    Settings st(kNamespace, true);
    st.EraseAll();
    return true;
}

}  // namespace feiyu
