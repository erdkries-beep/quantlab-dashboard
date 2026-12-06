# Quant Lab Dashboard

Static user interface for an authenticated research API. This repository contains no market datasets, research parameters, credentials, or backtest results. An HTTPS API URL and user-provided token are required. Tokens remain in browser memory and are not bundled with the site or written to web application storage. Personal browsers may save the HTTPS endpoint as the username and the token as a password in the native password manager, and silently retrieve it where the browser supports Credential Management. Only the nonsecret preference flag is stored locally. Disable automatic connection on shared devices. The native password manager controls password deletion.



## 개인 프리셋

인증된 연구 API 연결 후 `만능시트 자유입력` 또는 기존 전략을 선택해 티어, 레짐, 종목, 전략별 입력을 편집할 수 있습니다. `프리셋에 추가`는 실행 결과가 아니라 설정과 초기 원금을 개인 서버 SQLite에 저장합니다. 날짜/출처는 재실행 때 선택하세요. 사용자 프리셋은 새 이름으로 저장하며 원본은 변경되지 않습니다. 개인 입력·로그인 정보는 이 저장소에 저장하지 않습니다.


### Daily paper tracking
After connecting to the private research API, select any built-in or named personal preset in Daily Tracking. Set the start date and source; initial capital comes from the saved preset. The Oracle daily-market task (06:30 KST) refreshes active tracks after its update, audit and backup. The dashboard reads private results, recent daily snapshots and the latest complete report; pause/resume and manual refresh never place orders. No private data or API credentials are committed to this site.

Track deletion removes the selected track and its history only. Personal preset deletion removes only the selected personal preset; registered tracks retain their frozen parameters and continue independently. Both actions require confirmation.
