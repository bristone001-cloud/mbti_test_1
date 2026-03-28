@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ========================================
echo   6단계: 로컬 서버 (Firebase 테스트용)
echo  ========================================
echo.
echo  아래 서버가 켜지면 브라우저에서 주소를 여세요:
echo.
echo      http://localhost:3000
echo.
echo  (이 검은 창을 닫으면 사이트가 열리지 않습니다.)
echo.
npx --yes serve . -l 3000
echo.
pause
