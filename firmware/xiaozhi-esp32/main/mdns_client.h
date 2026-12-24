#ifndef FEIYU_MDNS_CLIENT_H_
#define FEIYU_MDNS_CLIENT_H_

#include <cstdint>
#include <string>

namespace feiyu {

struct DiscoveredHost {
    std::string hostname;
    std::string ip;
    uint16_t port = 8765;
    std::string proto;
    std::string ws_path = "/xiaozhi/v1/";
    std::string ota_path = "/xiaozhi/ota/";
    bool found = false;
};

// M11: mDNS 自动发现客户端（查找局域网内 _feiyu._tcp / feiyu-host.local 宿主机）
class MdnsClient {
public:
    static constexpr const char* kServiceType = "_feiyu";
    static constexpr const char* kProto = "_tcp";
    static constexpr const char* kDefaultHostname = "feiyu-host";

    bool Init();
    DiscoveredHost Discover(uint32_t timeout_ms = 3000);
    bool DiscoverAndPersist(uint32_t timeout_ms = 3000);

private:
    bool initialized_ = false;
};

}  // namespace feiyu

#endif  // FEIYU_MDNS_CLIENT_H_
