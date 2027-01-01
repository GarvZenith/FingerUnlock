#pragma once
#include <windows.h>
#include <credentialprovider.h>

// Fields shown on the FingerUnlock tile.
enum FINGERUNLOCK_FIELD_ID {
    FUFI_TILE_IMAGE       = 0,   // Provider tile image (CPFT_TILE_IMAGE)
    FUFI_HEADER           = 1,   // "FingerUnlock" label (CPFT_LARGE_TEXT)
    FUFI_CMD_MOBILE       = 2,   // [&M] Mobile Fingerprint Unlock
    FUFI_CMD_LAPTOP       = 3,   // [&L] Laptop Password
    FUFI_PASSWORD_INPUT   = 4,   // Hidden initially, shown when [L] is clicked / pressed
    FUFI_SUBMIT_BUTTON    = 5,   // Submit arrow adjacent to password
    FUFI_SHOW_PASSWORD    = 6,   // Show/Hide password checkbox toggle (hidden until [L])
    FUFI_PASSWORD_PREVIEW = 7,   // Plain-text password preview when Show Password is checked
    FUFI_NUM_FIELDS       = 8,
};

// Pairs a field's visibility state with its interactive state.
struct FIELD_STATE_PAIR {
    CREDENTIAL_PROVIDER_FIELD_STATE             cpfs;
    CREDENTIAL_PROVIDER_FIELD_INTERACTIVE_STATE cpfis;
};

#define FINGERUNLOCK_CONFIG_PATH  L"C:\\FingerUnlock\\config.ini"
#define FINGERUNLOCK_TRIGGER_PATH L"C:\\FingerUnlock\\trigger.flag"
#define FINGERUNLOCK_LOG_PATH     L"C:\\FingerUnlock\\cp.log"
