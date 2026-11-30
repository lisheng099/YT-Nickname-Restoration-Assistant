// ===========================================================
// Config.js - 全域設定檔
// 用途：集中管理應用程式的所有參數設定，方便後續維護與調整。
// ===========================================================

const globalScope = typeof window !== "undefined" ? window : self;

globalScope.AppConfig = {
  // 快取儲存鍵值 (Storage Key)
  // 注意：此為存取瀏覽器本地資料庫的唯一識別碼，若修改將導致無法讀取舊使用者的歷史資料。
  CACHE_KEY: "yt_realname_store",

  // 使用者偏好設定的儲存鍵值
  SETTINGS_KEY: "yt_realname_settings",

  // 「點擊複製」功能的開關狀態鍵值
  CLICK_TO_COPY_KEY: "yt_realname_click_copy",

  // 「自訂暱稱與備註」功能的開關狀態鍵值 (預設開啟)
  LOCAL_NOTES_KEY: "yt_realname_local_notes",

  // 「還原聊天室與留言區的名稱」總開關 (false = 關閉；沒有值 = 開啟)
  // 關閉時頁面掃描器停止、背景不再自動向 YouTube 抓名稱，已替換的名稱即時還原；名稱快取保留
  RESTORE_NAMES_KEY: "yt_realname_restore_names",

  // 「抓取速度」模式的儲存鍵值 (NORMAL / SLOW)
  FETCH_SPEED_KEY: "yt_realname_fetch_speed",

  // 語言設定鍵值
  LANG_KEY: "yt_realname_lang",

  // 外觀主題設定鍵值 ("system" | "light" | "dark")
  THEME_KEY: "yt_realname_theme",

  // 拆分為兩個獨立的保險絲 Key，避免狀態寫入時發生 Race Condition
  // 儲存格式: { status: 'NORMAL' | 'TRIPPED', reason: string, timestamp: number }
  FUSE_FE_KEY: "yt_realname_fuse_frontend", // 前端保險絲 (控制 Scanner)
  FUSE_BE_KEY: "yt_realname_fuse_backend",  // 後端保險絲 (控制 Fetcher)

  // 本機自訂暱稱與備註變更通知鍵值
  NOTES_REV_KEY: "sm_viewer_notes_rev",

  // OBS 基礎擷取模式（指定彈出聊天室的綠幕背景與橫向模式）設定鍵值
  // 儲存格式: { targetUrl: string, greenScreen: boolean, horizontal: boolean }
  POPOUT_STYLE_KEY: "yt_realname_popout_style",

  // === 預設參數設定 ===
  // 名稱顯示的最大長度
  DEFAULT_MAX_LENGTH: 20,
  // 預設資料過期天數
  DEFAULT_TTL_DAYS: 15,
  // 預設資料刪除天數
  DEFAULT_DELETE_DAYS: 30,
  // 預設 Log 開關
  DEFAULT_DEBUG_MODE: false,
  // 預設語言
  DEFAULT_LANG: "en",

  // 除錯模式開關
  // true: 開啟詳細日誌 (Console Log)，便於開發除錯。
  // false: 關閉日誌，適用於正式發布版本，保持 Console 乾淨。
  DEBUG_MODE: false,

  // 保險絲閥值設定
  FUSE_CONFIG: {
    // 後端連續錯誤次數閥值 (超過此數字觸發後端熔斷)
    // 定義：抓不到資料、解析失敗、429 等
    BACKEND_ERROR_THRESHOLD: 10,
    
    // 前端 DOM 操作連續錯誤閥值 (超過此數字觸發前端熔斷)
    // 定義：找不到預期元素導致報錯、插入失敗等
    FRONTEND_ERROR_THRESHOLD: 20,
  },

  // 失敗快取 (Negative Cache)
  // 用途：查不到或抓取失敗的 handle 在這段時間內不再重複發送請求。
  NEGATIVE_CACHE: {
    NOT_FOUND_MS: 6 * 60 * 60 * 1000, // 頻道不存在 (404)：6 小時
    ERROR_MS: 60 * 1000, // 其他失敗 (逾時、429、解析失敗)：1 分鐘
    MAX_ENTRIES: 2000, // 記憶體內最多保留筆數
  },

  // 抓取速度控制 (Rate Limiting)
  // 用途：設定每次抓取的節流間隔（毫秒）與併發數；遇 429 或錯誤會自動降回單線程並指數退避。
  SPEED_PRESETS: {
    NORMAL: { MIN: 350, MAX: 700, CONCURRENCY: 3 }, // 一般模式：3 併發 + 動態節流
    SLOW: { MIN: 2000, MAX: 3500, CONCURRENCY: 1 }, // 安全模式：單線程慢速抓取 (高風險情境)
  },
};