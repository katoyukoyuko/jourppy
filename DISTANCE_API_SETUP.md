# Google Distance Matrix APIのセットアップ方法

## 現在の状況

実装は完了していますが、Google Distance Matrix APIを有効にする必要があります。

エラーメッセージ：
```
REQUEST_DENIED: You're calling a legacy API, which is not enabled for your project.
```

## セットアップ手順

### 方法1: Distance Matrix APIを有効にする（推奨・簡単）

1. **Google Cloud Consoleにアクセス**
   - https://console.cloud.google.com/

2. **プロジェクトを選択**
   - 現在使用しているプロジェクトを選択

3. **APIとサービス > ライブラリ**に移動

4. **"Distance Matrix API"を検索**

5. **「有効にする」をクリック**

6. **完了！**
   - アプリケーションがすぐに実際の道路距離で移動時間を計算できるようになります

### 料金

- **1リクエスト**: $0.005（約0.7円）
- **月額無料枠**: $200相当（約40,000リクエスト）

**実際の使用例**：
- 3泊4日の旅行（10箇所）= 約20-30リクエスト = 約$0.15（20円）
- 月10回の旅行計画 = 約$1.50（210円）

個人使用であれば、**ほぼ無料**で利用できます。

### 方法2: Routes API (New)に切り替える（将来推奨）

Googleは新しいRoutes APIを推奨していますが、実装がより複雑です。
必要に応じて、後で対応できます。

## 現在の動作

APIが有効になっていない場合：
- ✅ **自動的にHaversine計算にフォールバック**
- ✅ **エラーで停止しない**
- ⚠️ **精度は中程度**（直線距離ベース）

APIを有効にすると：
- ✅ **実際の道路ルートを使用**
- ✅ **高精度の移動時間**
- ✅ **Google Mapsと同じデータ**

## 確認方法

APIを有効にした後、以下のコマンドでテストできます：

```bash
npx tsx test-distance-api.ts
```

成功すると、ログに`[api]`と表示されます（現在は`[fallback]`）。
