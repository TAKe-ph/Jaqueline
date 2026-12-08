@echo off
rem Crea en el escritorio el icono "Caja Jaque_line".
rem La caja se abre en su propia ventana e imprime el ticket directo, sin preguntar.
set "URL=https://take-ph.github.io/Jaqueline/caja/"
set "NAV=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%NAV%" set "NAV=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%NAV%" set "NAV=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%NAV%" set "NAV=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%NAV%" set "NAV=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Caja Jaque_line.lnk'); $s.TargetPath='%NAV%'; $s.Arguments='--app=%URL% --kiosk-printing'; $s.IconLocation='%NAV%,0'; $s.Save()"
echo.
echo Listo: ya tienes "Caja Jaque_line" en el escritorio.
echo Recuerda poner la impresora de tickets como impresora predeterminada.
pause
