#ifndef FEIYU_CAPTIVE_PORTAL_H_
#define FEIYU_CAPTIVE_PORTAL_H_

#include <cstdint>
#include <functional>
#include <string>

namespace feiyu {

struct PortalSubmitPayload {
    std::string host;
    uint16_t port = 8765;
    std::string token;
};

// M11: 零代码配网 Captive Portal（mDNS 不可用时通过轻量网页表单写入 NVS 宿主机地址与令牌）
class CaptivePortal {
public:
    using OnConfiguredCallback = std::function<void(const PortalSubmitPayload&)>;

    void SetOnConfigured(OnConfiguredCallback cb);
    bool HandleFormSubmit(const PortalSubmitPayload& payload);
    std::string RenderConfigHtml() const;

private:
    OnConfiguredCallback on_configured_;
};

}  // namespace feiyu

#endif  // FEIYU_CAPTIVE_PORTAL_H_
