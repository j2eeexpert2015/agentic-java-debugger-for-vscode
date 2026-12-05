@echo off
rem Builds the Java modules (no tests) and the VS Code extension, installs the extension into VS Code and opens the
rem demo project in it. One step for the owner's manual try-out (docs/local-commands.md, 1a).
rem Machine settings: extension\try-out.properties (copy try-out.properties.example; never committed).
setlocal
set "EXT=%~dp0.."
for %%I in ("%EXT%") do set "EXT=%%~fI"
for %%I in ("%EXT%\..") do set "ROOT=%%~fI"
set "PROPS=%EXT%\try-out.properties"
set "DEMO="
set "VSCODEDIR="
if not exist "%PROPS%" echo try-out: no %PROPS% ^(optional: demoFolder, vscodeFolder^); going on without it.
if exist "%PROPS%" for /f "usebackq tokens=1,* delims==" %%a in ("%PROPS%") do (
  if /i "%%a"=="demoFolder" set "DEMO=%%b"
  if /i "%%a"=="vscodeFolder" set "VSCODEDIR=%%b"
)

rem VS Code's command line: vscodeFolder from try-out.properties, then the usual install folders, then "code" on the PATH.
set "CODE="
if defined VSCODEDIR if exist "%VSCODEDIR%\bin\code.cmd" set "CODE=%VSCODEDIR%\bin\code.cmd"
if not defined CODE if exist "%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd" set "CODE=%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd"
if not defined CODE if exist "%ProgramFiles%\Microsoft VS Code\bin\code.cmd" set "CODE=%ProgramFiles%\Microsoft VS Code\bin\code.cmd"
if not defined CODE for %%C in (code.cmd) do if not "%%~$PATH:C"=="" set "CODE=%%~$PATH:C"
if not defined CODE (
  echo try-out: VS Code's command line was not found. Set vscodeFolder in %PROPS% ^(the folder with Code.exe^),
  echo          or install the extension by hand: Extensions view, ... menu, Install from VSIX.
)

echo try-out: 1/4 building the Java modules (report, mcp-server; no tests)
pushd "%ROOT%" || exit /b 1
call mvn -q clean package -DskipTests
if errorlevel 1 ( popd & echo try-out: the Maven build failed & exit /b 1 )
rem The build stamp the page footer shows ("unknown" means the build found no git commit in this folder).
set "STAMP=report\target\classes\org\learningfromexperience\agentdebug\report\build-stamp.properties"
if exist "%STAMP%" for /f "usebackq tokens=1,* delims==" %%a in ("%STAMP%") do if /i "%%a"=="commit" echo try-out: build stamp commit %%b
popd

echo try-out: 2/4 installing the extension's build tools (npm)
pushd "%EXT%" || exit /b 1
call npm install --no-audit --no-fund
if errorlevel 1 ( popd & echo try-out: npm install failed & exit /b 1 )

echo try-out: 3/4 packaging the extension
call npm run package
if errorlevel 1 ( popd & echo try-out: packaging failed & exit /b 1 )

echo try-out: 4/4 installing it into VS Code
if not defined CODE ( popd & echo try-out: packaged %EXT%\agentic-debugger-java.vsix - install it by hand ^(Install from VSIX^). & exit /b 1 )
call "%CODE%" --install-extension "%EXT%\agentic-debugger-java.vsix" --force
if errorlevel 1 ( popd & echo try-out: VS Code did not install the extension & exit /b 1 )
popd

if defined DEMO (
  echo try-out: opening %DEMO%
  call "%CODE%" "%DEMO%"
) else (
  echo try-out: demoFolder is not set in %PROPS%; open your Java project in VS Code yourself.
)
echo try-out: done. In VS Code run "Agentic Debugger: Set Up" once, then start claude in the project's terminal.
exit /b 0
