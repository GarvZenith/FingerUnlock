#include "CFingerUnlockCredential.h"
#include "helpers.h"
#include "guid.h"
#include "dll.h"
#include <shlwapi.h>    // SHStrDupW, QISearch
#include <ntsecapi.h>
#include <wincrypt.h>   // CryptUnprotectData (DPAPI)
#include <stdio.h>
#include <math.h>

// Stage 2 (ECDH): the service drops a DPAPI(LocalMachine)-protected password at
// C:\FingerUnlock\cred.bin on an approved unlock. Read it once, wipe + delete it,
// and return true. If it isn't there we fall back to config.ini (Stage 1 path),
// so nothing breaks during rollout.
static bool ReadCredBlob(PWSTR pwzOut, DWORD cchOut)
{
    LPCWSTR path = L"C:\\FingerUnlock\\cred.bin";
    HANDLE h = CreateFileW(path, GENERIC_READ, 0, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return false;

    bool ok = false;
    DWORD size = GetFileSize(h, NULL);
    if (size > 0 && size < 8192) {
        BYTE* buf = (BYTE*)LocalAlloc(LPTR, size);
        DWORD read = 0;
        if (buf && ReadFile(h, buf, size, &read, NULL) && read == size) {
            DATA_BLOB in;  in.cbData = read; in.pbData = buf;
            DATA_BLOB out; out.cbData = 0;   out.pbData = NULL;
            if (CryptUnprotectData(&in, NULL, NULL, NULL, NULL, 0, &out)) {
                DWORD chars = out.cbData / sizeof(WCHAR);   // stored as UTF-16LE
                if (chars < cchOut) {
                    memcpy(pwzOut, out.pbData, out.cbData);
                    pwzOut[chars] = L'\0';
                    ok = true;
                }
                SecureZeroMemory(out.pbData, out.cbData);
                LocalFree(out.pbData);
            }
        }
        if (buf) { SecureZeroMemory(buf, size); LocalFree(buf); }
    }
    CloseHandle(h);
    DeleteFileW(path);   // one-shot: consume it
    return ok;
}

CFingerUnlockCredential::CFingerUnlockCredential()
    : _cRef(1), _cpus(CPUS_INVALID), _pCredProvCredentialEvents(NULL),
      _bWaitingForChoice(true), _bShowPassword(false)
{
    DllAddRef();
    ZeroMemory(_rgFieldDescriptors, sizeof(_rgFieldDescriptors));
    ZeroMemory(_rgFieldStatePairs,  sizeof(_rgFieldStatePairs));
    ZeroMemory(_szManualPassword,   sizeof(_szManualPassword));
    ZeroMemory(_szPasswordPreview,  sizeof(_szPasswordPreview));
}

CFingerUnlockCredential::~CFingerUnlockCredential()
{
    for (int i = 0; i < FUFI_NUM_FIELDS; i++)
        CoTaskMemFree(_rgFieldDescriptors[i].pszLabel);
    DllRelease();
}

HRESULT CFingerUnlockCredential::Initialize(CREDENTIAL_PROVIDER_USAGE_SCENARIO cpus,
                                            const CREDENTIAL_PROVIDER_FIELD_DESCRIPTOR* rgcpfd,
                                            const FIELD_STATE_PAIR* rgfsp)
{
    _cpus = cpus;
    HRESULT hr = S_OK;
    for (int i = 0; i < FUFI_NUM_FIELDS && SUCCEEDED(hr); i++) {
        _rgFieldStatePairs[i]              = rgfsp[i];
        _rgFieldDescriptors[i].dwFieldID   = rgcpfd[i].dwFieldID;
        _rgFieldDescriptors[i].cpft        = rgcpfd[i].cpft;
        _rgFieldDescriptors[i].guidFieldType = rgcpfd[i].guidFieldType;
        if (rgcpfd[i].pszLabel)
            hr = SHStrDupW(rgcpfd[i].pszLabel, &_rgFieldDescriptors[i].pszLabel);
        else
            _rgFieldDescriptors[i].pszLabel = NULL;
    }
    return hr;
}

// ---- IUnknown ---------------------------------------------------------------
ULONG CFingerUnlockCredential::AddRef()  { return InterlockedIncrement(&_cRef); }
ULONG CFingerUnlockCredential::Release()
{
    LONG cRef = InterlockedDecrement(&_cRef);
    if (!cRef) delete this;
    return cRef;
}
HRESULT CFingerUnlockCredential::QueryInterface(REFIID riid, void** ppv)
{
    static const QITAB qit[] = { QITABENT(CFingerUnlockCredential, ICredentialProviderCredential), {0} };
    return QISearch(this, qit, riid, ppv);
}

// ---- Boilerplate UI plumbing ------------------------------------------------
HRESULT CFingerUnlockCredential::Advise(ICredentialProviderCredentialEvents* pcpce)
{
    if (_pCredProvCredentialEvents) _pCredProvCredentialEvents->Release();
    _pCredProvCredentialEvents = pcpce;
    if (pcpce) pcpce->AddRef();
    return S_OK;
}
HRESULT CFingerUnlockCredential::UnAdvise()
{
    if (_pCredProvCredentialEvents) _pCredProvCredentialEvents->Release();
    _pCredProvCredentialEvents = NULL;
    return S_OK;
}
HRESULT CFingerUnlockCredential::SetSelected(BOOL* pbAutoLogon) { *pbAutoLogon = FALSE; return S_OK; }
HRESULT CFingerUnlockCredential::SetDeselected() { return S_OK; }

HRESULT CFingerUnlockCredential::GetFieldState(DWORD dwFieldID,
                                               CREDENTIAL_PROVIDER_FIELD_STATE* pcpfs,
                                               CREDENTIAL_PROVIDER_FIELD_INTERACTIVE_STATE* pcpfis)
{
    if (dwFieldID < FUFI_NUM_FIELDS && pcpfs && pcpfis) {
        *pcpfs  = _rgFieldStatePairs[dwFieldID].cpfs;
        *pcpfis = _rgFieldStatePairs[dwFieldID].cpfis;
        return S_OK;
    }
    return E_INVALIDARG;
}

HRESULT CFingerUnlockCredential::GetStringValue(DWORD dwFieldID, PWSTR* ppwsz)
{
    if (dwFieldID < FUFI_NUM_FIELDS && ppwsz) {
        if (dwFieldID == FUFI_PASSWORD_INPUT) {
            return SHStrDupW(_szManualPassword, ppwsz);
        }
        if (dwFieldID == FUFI_PASSWORD_PREVIEW) {
            return SHStrDupW(_szPasswordPreview, ppwsz);
        }
        PCWSTR psz = _rgFieldDescriptors[dwFieldID].pszLabel ? _rgFieldDescriptors[dwFieldID].pszLabel : L"";
        return SHStrDupW(psz, ppwsz);
    }
    return E_INVALIDARG;
}

static HBITMAP CreatePremultipliedDIBFromBuffer(const BYTE* pBuffer, DWORD fileSize)
{
    if (fileSize < sizeof(BITMAPFILEHEADER) + sizeof(BITMAPINFOHEADER))
        return NULL;

    const BITMAPFILEHEADER* pbfh = (const BITMAPFILEHEADER*)pBuffer;
    const BITMAPINFOHEADER* pbih = (const BITMAPINFOHEADER*)(pBuffer + sizeof(BITMAPFILEHEADER));

    if (pbfh->bfType != 0x4D42 || pbih->biBitCount != 32)
        return NULL;

    int width = pbih->biWidth;
    int height = abs(pbih->biHeight);
    DWORD cbImage = width * height * 4;

    if (pbfh->bfOffBits + cbImage > fileSize)
        return NULL;

    BITMAPINFO bmi = {0};
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = width;
    bmi.bmiHeader.biHeight = -(LONG)height; // top-down DIB
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;

    VOID* pvBits = NULL;
    HBITMAP hbmp = CreateDIBSection(NULL, &bmi, DIB_RGB_COLORS, &pvBits, NULL, 0);
    if (!hbmp || !pvBits)
        return NULL;

    const BYTE* pSrc = pBuffer + pbfh->bfOffBits;
    if (pbih->biHeight > 0) {
        // Bottom-up source: invert row order for top-down DIB
        DWORD rowBytes = width * 4;
        for (int y = 0; y < height; y++) {
            memcpy((BYTE*)pvBits + y * rowBytes, pSrc + (height - 1 - y) * rowBytes, rowBytes);
        }
    } else {
        memcpy(pvBits, pSrc, cbImage);
    }

    return hbmp;
}

HRESULT CFingerUnlockCredential::GetBitmapValue(DWORD dwFieldID, HBITMAP* phbmp)
{
    if (dwFieldID != FUFI_TILE_IMAGE || !phbmp)
        return E_INVALIDARG;

    *phbmp = NULL;

    // 1. Try loading from C:\FingerUnlock\tile.bmp
    LPCWSTR path = L"C:\\FingerUnlock\\tile.bmp";
    HANDLE hFile = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (hFile != INVALID_HANDLE_VALUE) {
        DWORD size = GetFileSize(hFile, NULL);
        if (size > 0 && size < 5 * 1024 * 1024) {
            BYTE* buf = (BYTE*)LocalAlloc(LPTR, size);
            DWORD read = 0;
            if (buf && ReadFile(hFile, buf, size, &read, NULL) && read == size) {
                *phbmp = CreatePremultipliedDIBFromBuffer(buf, size);
            }
            if (buf) LocalFree(buf);
        }
        CloseHandle(hFile);
    }

    // 2. Fallback to embedded DLL resource
    if (!*phbmp && g_hInst) {
        HRSRC hRes = FindResourceW(g_hInst, MAKEINTRESOURCEW(101), RT_RCDATA);
        if (hRes) {
            HGLOBAL hData = LoadResource(g_hInst, hRes);
            if (hData) {
                DWORD resSize = SizeofResource(g_hInst, hRes);
                const BYTE* pResBytes = (const BYTE*)LockResource(hData);
                if (pResBytes && resSize > 0) {
                    *phbmp = CreatePremultipliedDIBFromBuffer(pResBytes, resSize);
                }
            }
        }
    }

    return *phbmp ? S_OK : E_FAIL;
}
HRESULT CFingerUnlockCredential::GetCheckboxValue(DWORD dwFieldID, BOOL* pbChecked, PWSTR* ppwszLabel)
{
    if (dwFieldID == FUFI_SHOW_PASSWORD && pbChecked && ppwszLabel) {
        *pbChecked = _bShowPassword ? TRUE : FALSE;
        return SHStrDupW(L"Show password", ppwszLabel);
    }
    return E_NOTIMPL;
}

HRESULT CFingerUnlockCredential::GetSubmitButtonValue(DWORD dwFieldID, DWORD* pdwAdjacentTo)
{
    if (dwFieldID == FUFI_SUBMIT_BUTTON && pdwAdjacentTo) { *pdwAdjacentTo = FUFI_PASSWORD_INPUT; return S_OK; }
    return E_INVALIDARG;
}

static void CpLog(LPCWSTR msg)
{
    HANDLE h = CreateFileW(FINGERUNLOCK_LOG_PATH, FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h != INVALID_HANDLE_VALUE) {
        SYSTEMTIME st; GetLocalTime(&st);
        WCHAR buf[512];
        int len = swprintf_s(buf, L"[%02d:%02d:%02d] %s\r\n", st.wHour, st.wMinute, st.wSecond, msg);
        DWORD written = 0;
        WriteFile(h, buf, len * sizeof(WCHAR), &written, NULL);
        CloseHandle(h);
    }
}

HRESULT CFingerUnlockCredential::GetComboBoxValueCount(DWORD, DWORD*, DWORD*) { return E_NOTIMPL; }
HRESULT CFingerUnlockCredential::GetComboBoxValueAt(DWORD, DWORD, PWSTR*)     { return E_NOTIMPL; }

HRESULT CFingerUnlockCredential::SetStringValue(DWORD dwFieldID, PCWSTR pwz)
{
    if (dwFieldID == FUFI_PASSWORD_INPUT && pwz) {
        wcsncpy_s(_szManualPassword, pwz, _TRUNCATE);
        if (_bShowPassword) {
            swprintf_s(_szPasswordPreview, L"Typed: %s", _szManualPassword[0] ? _szManualPassword : L"(empty)");
            if (_pCredProvCredentialEvents) {
                _pCredProvCredentialEvents->SetFieldString(this, FUFI_PASSWORD_PREVIEW, _szPasswordPreview);
            }
        }
        return S_OK;
    }
    return E_NOTIMPL;
}

HRESULT CFingerUnlockCredential::SetCheckboxValue(DWORD dwFieldID, BOOL bChecked)
{
    if (dwFieldID == FUFI_SHOW_PASSWORD) {
        _bShowPassword = (bChecked != FALSE);
        CREDENTIAL_PROVIDER_FIELD_STATE state = _bShowPassword ? CPFS_DISPLAY_IN_SELECTED_TILE : CPFS_HIDDEN;
        _rgFieldStatePairs[FUFI_PASSWORD_PREVIEW].cpfs = state;
        if (_bShowPassword) {
            swprintf_s(_szPasswordPreview, L"Typed: %s", _szManualPassword[0] ? _szManualPassword : L"(empty)");
        } else {
            SecureZeroMemory(_szPasswordPreview, sizeof(_szPasswordPreview));
        }
        if (_pCredProvCredentialEvents) {
            _pCredProvCredentialEvents->SetFieldString(this, FUFI_PASSWORD_PREVIEW, _szPasswordPreview);
            _pCredProvCredentialEvents->SetFieldState(this, FUFI_PASSWORD_PREVIEW, state);
            _pCredProvCredentialEvents->SetFieldInteractiveState(this, FUFI_PASSWORD_INPUT, CPFIS_FOCUSED);
        }
        return S_OK;
    }
    return E_NOTIMPL;
}
HRESULT CFingerUnlockCredential::SetComboBoxSelectedValue(DWORD, DWORD)     { return E_NOTIMPL; }

HRESULT CFingerUnlockCredential::CommandLinkClicked(DWORD dwFieldID)
{
    if (dwFieldID == FUFI_CMD_MOBILE) {
        CpLog(L"CommandLinkClicked: FUFI_CMD_MOBILE");
        // [M] Mobile Fingerprint: Signal service to fire immediate push to phone
        HANDLE h = CreateFileW(FINGERUNLOCK_TRIGGER_PATH, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
        if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
        return S_OK;
    }
    else if (dwFieldID == FUFI_CMD_LAPTOP) {
        CpLog(L"CommandLinkClicked: FUFI_CMD_LAPTOP");
        _bWaitingForChoice = false;
        // [L] Laptop Password: Show the password box, submit arrow, and Show Password toggle
        _rgFieldStatePairs[FUFI_PASSWORD_INPUT].cpfs = CPFS_DISPLAY_IN_SELECTED_TILE;
        _rgFieldStatePairs[FUFI_SUBMIT_BUTTON].cpfs  = CPFS_DISPLAY_IN_SELECTED_TILE;
        _rgFieldStatePairs[FUFI_SHOW_PASSWORD].cpfs  = CPFS_DISPLAY_IN_SELECTED_TILE;
        if (_pCredProvCredentialEvents) {
            _pCredProvCredentialEvents->SetFieldState(this, FUFI_PASSWORD_INPUT, CPFS_DISPLAY_IN_SELECTED_TILE);
            _pCredProvCredentialEvents->SetFieldState(this, FUFI_SUBMIT_BUTTON, CPFS_DISPLAY_IN_SELECTED_TILE);
            _pCredProvCredentialEvents->SetFieldState(this, FUFI_SHOW_PASSWORD, CPFS_DISPLAY_IN_SELECTED_TILE);
            _pCredProvCredentialEvents->SetFieldInteractiveState(this, FUFI_PASSWORD_INPUT, CPFIS_FOCUSED);
        }
        return S_OK;
    }
    return E_NOTIMPL;
}

void CFingerUnlockCredential::TriggerChoice(DWORD dwFieldID)
{
    CommandLinkClicked(dwFieldID);
}

// ---- The actual unlock ------------------------------------------------------
// Called when the tile is submitted. We read the stored credential, pack it the
// way LSA wants, and return CPGSR_RETURN_CREDENTIAL_FINISHED so LogonUI submits
// it.
HRESULT CFingerUnlockCredential::GetSerialization(
    CREDENTIAL_PROVIDER_GET_SERIALIZATION_RESPONSE* pcpgsr,
    CREDENTIAL_PROVIDER_CREDENTIAL_SERIALIZATION* pcpcs,
    PWSTR* ppwszOptionalStatusText,
    CREDENTIAL_PROVIDER_STATUS_ICON* pcpsiOptionalStatusIcon)
{
    *ppwszOptionalStatusText  = NULL;
    *pcpsiOptionalStatusIcon  = CPSI_NONE;

    WCHAR wzUser[256]   = {0};
    WCHAR wzPass[256]   = {0};
    WCHAR wzDomain[256] = {0};
    GetPrivateProfileStringW(L"credentials", L"username", L"", wzUser,   ARRAYSIZE(wzUser),   FINGERUNLOCK_CONFIG_PATH);
    GetPrivateProfileStringW(L"credentials", L"domain",   L".", wzDomain, ARRAYSIZE(wzDomain), FINGERUNLOCK_CONFIG_PATH);

    // Password resolution:
    // 1. Manual password entered on laptop via [L]
    if (_szManualPassword[0] != L'\0') {
        wcsncpy_s(wzPass, _szManualPassword, _TRUNCATE);
        SecureZeroMemory(_szManualPassword, sizeof(_szManualPassword));
        SecureZeroMemory(_szPasswordPreview, sizeof(_szPasswordPreview));
        CpLog(L"GetSerialization: using manual password entered via [L]");
    }
    // 2. Phone-delivered DPAPI blob (Stage 2 ECDH via [M] / background push)
    else if (ReadCredBlob(wzPass, ARRAYSIZE(wzPass))) {
        CpLog(L"GetSerialization: read decrypted cred.bin from phone approve");
    }
    else {
        // 3. Fallback to config.ini
        GetPrivateProfileStringW(L"credentials", L"password", L"", wzPass, ARRAYSIZE(wzPass), FINGERUNLOCK_CONFIG_PATH);
        if (wzPass[0] != L'\0') {
            CpLog(L"GetSerialization: using config.ini fallback password");
        } else {
            CpLog(L"GetSerialization: WARNING cred.bin missing and config.ini password is empty!");
        }
    }

    // "." (or blank) means "this machine" -> use the local computer name.
    if (wzDomain[0] == L'\0' || (wzDomain[0] == L'.' && wzDomain[1] == L'\0')) {
        DWORD cch = ARRAYSIZE(wzDomain);
        GetComputerNameW(wzDomain, &cch);
    }

    if (wzUser[0] == L'\0') {
        SHStrDupW(L"FingerUnlock: config.ini missing username.", ppwszOptionalStatusText);
        *pcpsiOptionalStatusIcon = CPSI_ERROR;
        return S_FALSE;   // keep the tile up, show the message
    }

    KERB_INTERACTIVE_UNLOCK_LOGON kiul;
    HRESULT hr = KerbInteractiveUnlockLogonInit(wzDomain, wzUser, wzPass, _cpus, &kiul);
    if (SUCCEEDED(hr)) {
        BYTE* rgb = NULL; DWORD cb = 0;
        hr = KerbInteractiveUnlockLogonPack(kiul, &rgb, &cb);
        if (SUCCEEDED(hr)) {
            ULONG ulAuthPackage;
            hr = RetrieveNegotiateAuthPackage(&ulAuthPackage);
            if (SUCCEEDED(hr)) {
                pcpcs->ulAuthenticationPackage = ulAuthPackage;
                pcpcs->clsidCredentialProvider = CLSID_FingerUnlock;
                pcpcs->rgbSerialization        = rgb;
                pcpcs->cbSerialization         = cb;
                *pcpgsr = CPGSR_RETURN_CREDENTIAL_FINISHED;
            } else {
                CoTaskMemFree(rgb);
            }
        }
    }

    SecureZeroMemory(wzPass, sizeof(wzPass));   // don't leave the password in memory
    return hr;
}

HRESULT CFingerUnlockCredential::ReportResult(NTSTATUS, NTSTATUS,
                                              PWSTR* ppwszOptionalStatusText,
                                              CREDENTIAL_PROVIDER_STATUS_ICON* pcpsi)
{
    *ppwszOptionalStatusText = NULL;
    *pcpsi = CPSI_NONE;
    return S_OK;
}
