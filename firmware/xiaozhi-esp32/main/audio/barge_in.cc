#include "barge_in.h"

namespace feiyu {

BargeInController::BargeInController(BargeInConfig cfg) : cfg_(cfg) {}

void BargeInController::SetAbortCallback(AbortCallback cb) {
    on_abort_ = std::move(cb);
}

bool BargeInController::OnVadFrame(bool is_speaking, bool voice_detected, bool aec_active, uint64_t now_ms) {
    if (!cfg_.enabled || !is_speaking) {
        streak_ = 0;
        return false;
    }
    if (cfg_.aec_required && !aec_active) {
        streak_ = 0;
        return false;
    }
    if (!voice_detected) {
        streak_ = 0;
        return false;
    }

    streak_++;
    if (streak_ < cfg_.vad_trigger_frames) {
        return false;
    }
    if (last_abort_ms_ > 0 && now_ms > last_abort_ms_ && (now_ms - last_abort_ms_) < cfg_.cooldown_ms) {
        return false;
    }

    streak_ = 0;
    last_abort_ms_ = now_ms;
    interrupt_count_++;
    if (on_abort_) {
        on_abort_();
    }
    return true;
}

void BargeInController::Reset() {
    streak_ = 0;
}

}  // namespace feiyu
