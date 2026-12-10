@echo off
setlocal
"%~dp0runtime\node.exe" --require "%~dp0resources\app\configure.cjs" "%~dp0resources\app\game\server.cjs" %*
exit /b %errorlevel%
