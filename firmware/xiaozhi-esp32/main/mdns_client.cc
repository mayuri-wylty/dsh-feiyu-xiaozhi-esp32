#include "mdns_client.h"

#include "config_nvs.h"

#include <esp_log.h>
#if __has_include(<mdns.h>)
#include <mdns.h>
#define FEIYU_HAS_ESP_MDNS 1
#else
#define FEIYU_HAS_ESP_MDNS 0
#endif

namespace feiyu {

static const char* kTag = "FeiyuMdns";

bool MdnsClient::Init() {
    if (initialized_) return true;
#if FEIYU_HAS_ESP_MDNS
    if (mdns_init() != ESP_OK) {
        ESP_LOGW(kTag, "mdns_init failed");
        return false;
    }
    initialized_ = true;
    return true;
#else
    ESP_LOGW(kTag, "mdns component not present in sdkconfig; falling back to NVS/CaptivePortal");
    return false;
#endif
}

DiscoveredHost MdnsClient::Discover(uint32_t timeout_ms) {
    DiscoveredHost out;
#if FEIYU_HAS_ESP_MDNS
    if (!initialized_ && !Init()) return out;

    mdns_result_t* results = nullptr;
    esp_err_t err = mdns_query_ptr(kServiceType, kProto, timeout_ms, 4, &results);
    if (err != ESP_OK || results == nullptr) {
        ESP_LOGW(kTag, "No _feiyu._tcp service found within %u ms", static_cast<unsigned>(timeout_ms));
        return out;
    }

    mdns_result_t* r = results;
    if (r->hostname != nullptr) out.hostname = r->hostname;
    if (r->port > 0) out.port = r->port;
    if (r->addr != nullptr && r->addr->addr.type == ESP_IPADDR_TYPE_V4) {
        char buf[16] = {0};
        esp_ip4addr_ntoa(&r->addr->addr.u_addr.ip4, buf, sizeof(buf));
        out.ip = buf;
    }
    for (size_t i = 0; i < r->txt_count; ++i) {
        if (!r->txt[i].key || !r->txt[i].value) continue;
        std::string k(r->txt[i].key);
        std::string v(r->txt[i].value);
        if (k == "proto") out.proto = v;
        else if (k == "ws") out.ws_path = v;
        else if (k == "ota") out.ota_path = v;
    }
    out.found = !out.ip.empty() && out.port > 0;
    mdns_query_results_free(results);
    if (out.found) {
        ESP_LOGI(kTag, "Discovered host %s:%u (%s)", out.ip.c_str(), out.port, out.hostname.c_str());
    }
#else
    (void)timeout_ms;
#endif
    return out;
}

bool MdnsClient::DiscoverAndPersist(uint32_t timeout_ms) {
    DiscoveredHost found = Discover(timeout_ms);
    if (!found.found) return false;
    ConfigNvs nvs;
    return nvs.UpdateHostAndPort(found.ip, found.port);
}

}  // namespace feiyu
