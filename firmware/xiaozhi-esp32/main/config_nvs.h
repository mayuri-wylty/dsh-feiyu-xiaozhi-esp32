#ifndef FEIYU_CONFIG_NVS_H_
#define FEIYU_CONFIG_NVS_H_

#include <cstdint>
#include <string>

namespace feiyu {

struct HostEndpointConfig {
    std::string host;
    uint16_t port = 8765;
    std::string ota_url;
    std::string ws_url;
    std::string token;

    bool IsValid() const {
        return !host.empty() && port > 0;
    }
};

// M11: 运行期 NVS 宿主机配置存储（消除编译期硬编码 CONFIG_OTA_URL 限制）
class ConfigNvs {
public:
    static constexpr const char* kNamespace = "feiyu_v2";

    bool Load(HostEndpointConfig& out) const;
    bool Save(const HostEndpointConfig& cfg) const;
    bool UpdateHostAndPort(const std::string& host, uint16_t port) const;
    bool Clear() const;

    static std::string BuildOtaUrl(const std::string& host, uint16_t port);
    static std::string BuildWsUrl(const std::string& host, uint16_t port);
};

}  // namespace feiyu

#endif  // FEIYU_CONFIG_NVS_H_
