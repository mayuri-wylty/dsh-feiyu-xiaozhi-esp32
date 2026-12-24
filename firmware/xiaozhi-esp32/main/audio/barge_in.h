#ifndef FEIYU_BARGE_IN_H_
#define FEIYU_BARGE_IN_H_

#include <cstdint>
#include <functional>

namespace feiyu {

struct BargeInConfig {
    bool enabled = true;
    bool aec_required = true;
    uint16_t vad_trigger_frames = 3;  // 连续命中帧数，防瞬态噪声误打断
    uint32_t cooldown_ms = 350;
};

// M12: 硬件级全双工打断（Barge-in）控制器
class BargeInController {
public:
    using AbortCallback = std::function<void()>;

    explicit BargeInController(BargeInConfig cfg = {});
    void SetAbortCallback(AbortCallback cb);

    // 在播报期间每次收到 AFE VAD 帧时调用；返回 true 表示已触发打断
    bool OnVadFrame(bool is_speaking, bool voice_detected, bool aec_active, uint64_t now_ms);
    void Reset();

    uint32_t interrupt_count() const { return interrupt_count_; }

private:
    BargeInConfig cfg_;
    AbortCallback on_abort_;
    uint16_t streak_ = 0;
    uint64_t last_abort_ms_ = 0;
    uint32_t interrupt_count_ = 0;
};

}  // namespace feiyu

#endif  // FEIYU_BARGE_IN_H_
