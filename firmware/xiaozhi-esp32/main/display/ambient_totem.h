#ifndef FEIYU_AMBIENT_TOTEM_H_
#define FEIYU_AMBIENT_TOTEM_H_

#include <cstdint>
#include <string>

namespace feiyu {

struct AmbientTotemFrame {
    std::string time_text = "00:00";
    std::string emotion = "calm";
    std::string focus = "free";
    std::string focus_label = "自由时间";
    uint16_t unread = 0;
    uint16_t pending_outbox = 0;
    uint8_t brightness = 80;  // 0..100（夜间自动降亮度防烧屏）
    bool night_mode = false;
    uint64_t ts_ms = 0;
};

// M12: 桌面常驻环境图腾（Ambient Totem）状态机与低功耗渲染协调器
class AmbientTotem {
public:
    bool ApplyJsonFrame(const std::string& json_payload);
    const AmbientTotemFrame& current() const { return frame_; }
    uint8_t EffectiveBrightness() const;
    std::string FormatStatusLine() const;

private:
    AmbientTotemFrame frame_;
};

}  // namespace feiyu

#endif  // FEIYU_AMBIENT_TOTEM_H_
