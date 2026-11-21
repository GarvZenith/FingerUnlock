#pragma once
#include <windows.h>
// Global DLL reference counting — keeps the DLL loaded while any COM object lives.
void DllAddRef();
void DllRelease();
extern HINSTANCE g_hInst;
