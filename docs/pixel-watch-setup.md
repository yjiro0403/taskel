# Pixel Watch版タスケル 導入手順（個人利用サイドロード）

Pixel Watch（Wear OS 6 / Wi-Fi 前提・LTE なし運用）向けの導入手順です。Play ストア公開は行わず、ワイヤレス ADB で APK をサイドロードします。

> **重要**: 本番環境への DB マイグレーション適用、サーバーデプロイ、実機導入は、**必ず人の確認後に実施してください**。

## 確認状況

- **確認済み**: ローカル環境での `:app`・`:wear` 両 APK のビルド成功、watch APK の署名検証成功（いずれも Firebase 設定ファイルなしの状態で確認）
- **未実施（実機・配信未検証）**: Firebase 設定ファイル配置後のビルド・FCM 配信疎通、本番適用、Pixel Watch 実機検証（全画面通知権限・画面消灯時起動・常駐通知非転送・BT→Wi-Fi 切替）

---

## 1. DB マイグレーション（本番適用は人の確認後）

対象: `supabase/migrations/20261219153000_watch_pairing.sql`

- 追加内容: `watch_pairings`、`watch_pair_confirm_limits`、`device_tokens.platform`、`watch_pair_confirm` RPC（いずれも `service_role` 経由のみアクセス可）
- 適用手順: 内容確認と人の承認後、`docs/supabase-migration-runbook.md` に従って適用する
- 未適用時は `/watch` および「設定 → 外部連携」に未準備の案内が出て、関連 API は `503` を返す

---

## 2. FCM（Firebase）設定

アラーム鳴動通知と全端末停止には、スマホ版と同じ Firebase プロジェクトを使います（詳細は `docs/alarm-setup.md`）。

- **サーバー側**: 環境変数 `FIREBASE_SERVICE_ACCOUNT` にスマホ版と同じサービスアカウント JSON が設定済みなら追加設定は不要
- **腕時計アプリ側**: スマホ版と同一の `applicationId` を使用。`android/wear/google-services.json`（git 管理外）を配置してビルドすると FCM が有効になる
- `google-services.json` が無くてもビルド・タスク操作・アプリ起動時の鳴動取り直し（`/api/watch/alarms/ringing`）は動作するが、FCM による自動割り込み通知は無効になる

---

## 3. APK ビルド（ローカル）

> **注意**: GitHub 側の `workflow` 権限がないため、時計専用の GitHub Actions ワークフロー（`wear.yml`）は今回の PR に同梱していません。また、既存の `.github/workflows/android-apk.yml` もスマホ版（`app-debug.apk`）のみを成果物として出力しており、時計専用 APK の成果物はありません。腕時計向け APK はローカルでビルドしてください。

前提: Node 22、JDK 21、Android SDK（`platform-tools` / `platforms;android-36` / `build-tools;36.0.0`）、`android/local.properties`（`sdk.dir=<Android SDK のパス>`）。

`android/settings.gradle` が Capacitor プロジェクトを参照するため、`:wear` のみのビルドでも `npm ci` と `npx cap sync android` が必要です。FCM を有効化する場合は、事前に `android/wear/google-services.json` を配置してからビルドします（配置後のビルド・配信は未検証）。

```bash
npm ci
npx cap sync android
cd android
./gradlew :wear:assembleDebug
# 出力: android/wear/build/outputs/apk/debug/wear-debug.apk
```

---

## 4. Wi-Fi ADB インストール

1. 腕時計で自宅 Wi-Fi を登録する（設定 → 接続 → Wi-Fi）
2. 開発者向けオプションを有効化する（設定 → システム → デバイス情報 → バージョン → ビルド番号を 7 回タップ）
3. 設定 → 開発者向けオプションで **ADB デバッグ** と **ワイヤレス デバッグ** を ON にする
4. 同一 Wi-Fi 上の PC から、腕時計の画面を点灯させた状態で実行する

```bash
# 初回のみ
adb pair <腕時計IP>:<ペア用ポート>

adb connect <腕時計IP>:<デバッグ用ポート>
adb install -r android/wear/build/outputs/apk/debug/wear-debug.apk
```

- 異なる署名キーの APK から入れ替える場合は、先に既存アプリをアンインストールしてから入れ直す
- 導入後は電池消費を抑えるためワイヤレス デバッグを OFF に戻す

---

## 5. 権限と全画面通知の制限

- **`POST_NOTIFICATIONS`**: 初回起動時にアプリから許可を要求する。未許可だとアラーム通知が出ない
- **`USE_FULL_SCREEN_INTENT`（実機未確認）**: Android 14+ / Wear OS 6 では自動付与されず、「特別なアプリアクセス → 全画面通知」等の手動許可が必要な場合がある
- **全画面起動・省電力の制限（実機未確認）**: 画面消灯・ロック状態での起動、`AlarmNotifier` の `setSilent(true)` による抑止有無、シアターモードや電池最適化の影響は実機確認が必要
- **通信前提（実機未確認）**: スマホ常駐通知の非転送および Bluetooth 切断後の Wi-Fi 自動切替秒数は実機未確認。LTE なし前提のため、外出先でスマホが遠く Wi-Fi もない環境は対象外

---

## 6. 連携・解除

連携は Bluetooth（Data Layer）を使わず、腕時計からサーバー API へ直接通信し、端末秘密（Android Keystore で暗号化保存）の SHA-256 で認証します。

### 連携（初回のみ）

1. 腕時計アプリを起動すると 6 文字のペアリングコード（10 分有効）が表示され、3 秒ごとに承認状態をポーリングする
2. ログイン済みの Web で `/watch`（または「設定 → 外部連携（`/settings/integrations`）」）を開き、コードを入力して「連携する」を押す
3. 承認されると腕時計が自動で今日のタスク一覧へ切り替わり、FCM トークンを登録する（Web 側に「アラーム通知: 準備完了」と表示）

> コード入力は 1 分 5 回まで、5 連続失敗で 10 分ロックされます。期限切れ時は腕時計側で自動再発行されます。

### 解除

1. Web の `/watch` または `/settings/integrations` の「連携中の腕時計」で **「連携解除」** を実行する
2. サーバー側でペアリング失効と `device_tokens` 削除が行われ、腕時計は次回通信時の `401` で端末秘密とキャッシュを破棄して連携画面に戻る

---

## 7. トラブルシュート

| 症状 | 確認ポイント |
| :--- | :--- |
| Web に「マイグレーション未適用」と出る | `20261219153000_watch_pairing.sql` が対象 DB に適用済みか確認（人の確認後に適用） |
| コード入力が通らない | 10 分失効・1 分 5 回制限・5 連続失敗による 10 分ロックを確認し、腕時計の最新コードを再入力 |
| 「アラーム通知: 待機中」のまま／鳴動時に反応しない | `android/wear/google-services.json` とサーバーの `FIREBASE_SERVICE_ACCOUNT` が同一 Firebase プロジェクトか確認。`adb logcat -s TaskelWearFcm TaskelWearFcmReg` でログ確認 |
| FCM は届くが画面消灯時に全画面が出ない | 通知権限・全画面通知権限・シアターモードを確認。`adb logcat \| grep "FSI suppressed"` で抑止有無を確認 |
| スマホから離れるとオフラインになる | 腕時計に自宅 Wi-Fi が登録済みか確認（BT 切断直後の自動切替には数秒かかる場合あり） |
| `adb connect` 失敗／`adb install` 署名不一致 | 同一 LAN・画面点灯状態で再接続。署名不一致は既存アプリをアンインストール後に再実行 |
| ローカルビルド失敗 | `npm ci`・`npx cap sync android` 実行済みか、JDK 21 と `android/local.properties` が揃っているか確認 |
