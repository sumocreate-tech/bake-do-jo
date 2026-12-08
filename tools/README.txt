問題パックを作ったときのスクリプトと元データ（参考用。GitHub に上げなくても動きます）

  answers.txt   … 各年度・大問の正解（大学入試センター公表の正解表から入力）
                   書式: 年 D大問[@最初の解答番号]: 問ごとに空白区切り、1問の中の解答番号はカンマ区切り
                         u1|3,u1|3 は「二つ選べ（順不同）」
  levels.txt    … 問題のタイプ（0 知識 / 1 考察 / 2 計算）。questions/<年>.js の lv と同じもの
  heads.py      … OCR 結果から「第N問」「問N」の見出し位置を探す
  plan.py       … どの大問を収録するか（無機・有機・高分子）
  build.py      … PDF のページ画像から 1問1枚の画像を切り出す
  make_packs.py … questions/<年>.js と questions/img/ を書き出す

  作業の流れ: PDF → ページ画像（300dpi, PyMuPDF）→ tesseract で OCR（jpn）→ build.py → make_packs.py
  ※ スクリプト内のフォルダの場所は作成時の環境のままなので、使うときは書き換えてください。
  ※ 正解やタイプを少し直すだけなら、questions/<年>.js を直接書き換えるのがかんたんです。
