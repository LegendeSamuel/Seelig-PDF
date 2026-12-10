; NSIS-Hooks für den Seelig-PDF-Installer (bundle.windows.nsis.installerHooks).
;
; Tauri registriert jede Dateizuordnung mit dem Programm-Icon ("...exe",0). Damit .md im
; Explorer ein eigenes Symbol bekommt, setzen wir nach der Installation das DefaultIcon der
; Dateiklassen auf die mitgelieferten .ico-Dateien (bundle.resources -> $INSTDIR\file-icons).
; Die Klassennamen sind die "name"-Werte aus bundle.fileAssociations in tauri.conf.json.
; Beim Deinstallieren entfernt Tauri die Klassenschlüssel samt DefaultIcon selbst.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\Seelig PDF Dokument\DefaultIcon" "" "$\"$INSTDIR\file-icons\pdf-file.ico$\",0"
  WriteRegStr SHCTX "Software\Classes\Markdown-Dokument\DefaultIcon" "" "$\"$INSTDIR\file-icons\md-file.ico$\",0"
  ; Explorer über geänderte Zuordnungen informieren (SHCNE_ASSOCCHANGED)
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
