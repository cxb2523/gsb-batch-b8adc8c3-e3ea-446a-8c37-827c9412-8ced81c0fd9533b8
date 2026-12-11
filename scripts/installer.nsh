; Additions to the Windows installer.
;
; On a computer with two graphics adapters (a laptop's integrated one and a discrete
; card), Windows chooses one for each program, and by default often the integrated one.
; Spout hands the picture over as a texture on the adapter that made it, which a receiver
; on the other adapter can list but cannot open: VJ software on the discrete card then
; sees "pulsr" and gets no picture. So the installer asks Windows to run pulsr on the
; high-performance adapter. It is the same per-program choice that Settings > System >
; Display > Graphics shows, kept for this user alone, and one already made there is left
; as it is.

!ifndef GPU_PREFERENCES
  !define GPU_PREFERENCES "Software\Microsoft\DirectX\UserGpuPreferences"
!endif

!macro customInstall
  Push $0
  ReadRegStr $0 HKCU "${GPU_PREFERENCES}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${If} $0 == ""
    WriteRegStr HKCU "${GPU_PREFERENCES}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "GpuPreference=2;"
  ${EndIf}
  Pop $0
!macroend

; An update runs the old version's uninstaller first, and must not lose the choice.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "${GPU_PREFERENCES}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${EndIf}
!macroend
