#include "ambient_totem.h"

#include <cJSON.h>
#include <algorithm>

namespace feiyu {

bool AmbientTotem::ApplyJsonFrame(const std::string& json_payload) {
    cJSON* root = cJSON_Parse(json_payload.c_str());
    if (!root || !cJSON_IsObject(root)) {
        if (root) cJSON_Delete(root);
        return false;
    }

    auto read_str = [&](const char* key, std::string& dst) {
        cJSON* item = cJSON_GetObjectItem(root, key);
        if (cJSON_IsString(item) && item->valuestring) dst = item->valuestring;
    };
    auto read_int = [&](const char* key, int fallback) -> int {
        cJSON* item = cJSON_GetObjectItem(root, key);
        return cJSON_IsNumber(item) ? item->valueint : fallback;
    };

    read_str("clock", frame_.time_text);
    read_str("time", frame_.time_text);
    read_str("mood", frame_.emotion);
    read_str("emotion", frame_.emotion);
    read_str("activity", frame_.focus);
    read_str("focus", frame_.focus);
    read_str("tickerText", frame_.focus_label);
    read_str("focusLabel", frame_.focus_label);

    int unread = read_int("unread", static_cast<int>(frame_.unread));
    frame_.unread = static_cast<uint16_t>(std::max(0, unread));
    int pending = read_int("unreadOutboxCount", read_int("pendingOutbox", static_cast<int>(frame_.pending_outbox)));
    frame_.pending_outbox = static_cast<uint16_t>(std::max(0, pending));
    int br = read_int("brightnessHint", read_int("brightness", static_cast<int>(frame_.brightness)));
    frame_.brightness = static_cast<uint8_t>(std::clamp(br, 5, 100));

    cJSON* night = cJSON_GetObjectItem(root, "nightMode");
    if (cJSON_IsBool(night)) {
        frame_.night_mode = cJSON_IsTrue(night);
    } else {
        frame_.night_mode = frame_.brightness <= 25;
    }

    cJSON* ts = cJSON_GetObjectItem(root, "ts");
    if (cJSON_IsNumber(ts) && ts->valuedouble > 0) {
        frame_.ts_ms = static_cast<uint64_t>(ts->valuedouble);
    }

    cJSON_Delete(root);
    return true;
}

uint8_t AmbientTotem::EffectiveBrightness() const {
    if (frame_.night_mode) {
        return std::min<uint8_t>(frame_.brightness, 22);
    }
    return frame_.brightness;
}

std::string AmbientTotem::FormatStatusLine() const {
    std::string line = frame_.time_text + " · " + frame_.focus_label;
    if (frame_.pending_outbox > 0) {
        line += " · 待审" + std::to_string(frame_.pending_outbox);
    } else if (frame_.unread > 0) {
        line += " · 未读" + std::to_string(frame_.unread);
    }
    return line;
}

}  // namespace feiyu
