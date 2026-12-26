# アメリカ大学ゴルフ部データ

米国の大学ゴルフ部 (NCAA D1・D2・D3、NAIA、NJCAA) の基本情報・ランキング・コーチ連絡先・SNS・ロスター・プロになった卒業生。
表は `supabase/migrations/0003_colleges.sql`、サイトは `/[lang]/colleges`。

## 構成

```
data/colleges/
  raw/<division>/<slug>.json    大学ごとの記録 (下の形)。division は d1 / d2 / d3
  rankings/<source>-<gender>-<division>-<as_of>.json   ランキング表 (下の形)
  ISSUES.md                     ランキングの照合漏れ・未収集項目の件数 (自動生成)
```

再生成: `python3 data/scripts/build_colleges.py`
→ `src/data/colleges.json` (サイト用) と `data/supabase/colleges_seed.sql` (Supabase 投入用) を書く。

## raw/<division>/<slug>.json

1大学1ファイル。男子・女子は `programs` に別々に入れる (どちらか一方しかない大学は片方だけ)。
形は `src/lib/colleges/types.ts` の `College` と同じ。`rankings` は書かない (rankings/ から付く)。

```json
{
  "slug": "stanford",                         // ファイル名と同じ。小文字・ハイフン
  "name_en": "Stanford University",           // 正式名
  "name_ja": null,                            // 日本語で通用している表記があれば
  "short_name": "Stanford",                   // ランキング表・結果での名前
  "aliases": [],                              // ランキング表で使われる別名 (照合用、サイトには出ない)
  "nickname": "Cardinal",
  "division": "D1",
  "conference": "ACC",
  "city": "Stanford",
  "state": "CA",                              // USPS 2文字
  "website_url": "https://www.stanford.edu",
  "athletics_url": "https://gostanford.com",
  "programs": [
    {
      "gender": "male",                       // male | female
      "golf_url": "https://gostanford.com/sports/mens-golf",
      "roster_url": "...", "coaches_url": "...",
      "instagram_url": null, "x_url": null, "facebook_url": null, "tiktok_url": null, "youtube_url": null,
      "roster_season": "2026-27",
      "roster_source_url": "...",
      "collected_at": "2026-10-05",
      "coaches": [
        {"name": "Conrad Ray", "title": "...", "email": null, "phone": null, "source_url": "..."}
      ],
      "roster": [
        {"name": "Jay Leng", "class_year": "JR", "redshirt": false,
         "hometown": "San Diego, California", "country": "US", "previous_school": null}
      ],
      "alumni_pros": [
        {"name": "...", "tours": ["PGA Tour"], "final_college_year": 2019, "country": "US", "source_url": "..."}
      ]
    }
  ],
  "sources": [
    {"url": "https://gostanford.com/sports/mens-golf/roster", "reuse_status": "ok", "note": "..."}
  ]
}
```

- `class_year`: FR / SO / JR / SR / GR (大学院・5年目)。"R-So." などのレッドシャツは `redshirt: true` + 学年。
- `country`: ISO 3166-1 alpha-2。米国内の出身地は `US`、海外は出身地の国。日本人選手は `JP` (サイトで日本人選手として数える)。
- コーチ: 大学の体育局公式サイトに載っている名前・役職・メール・電話だけ。個人の SNS や推測したメールアドレスは入れない。
- SNS: そのゴルフ部の公式アカウント (体育局全体のアカウントではなく)。見つからなければ null。
- `alumni_pros`: PGA Tour / LPGA Tour / Korn Ferry Tour / Epson Tour / DP World Tour / LET / JGTO / JLPGA などのツアーメンバー。
  出典 (大学の公式ページ、ツアーの選手ページ、Wikipedia など) を `source_url` に。
- `sources[].reuse_status`: `ok` / `unknown` / `restricted`。規約で転載が禁じられている出典は `restricted` にすると、
  その大学はサイトと seed.sql から外れる (関東高ゴ連と同じ扱い)。

## rankings/*.json

```json
{
  "source": "Golf Channel preseason",
  "as_of": "2026-08-31",
  "source_url": "https://...",
  "division": "D1",
  "gender": "male",
  "entries": [{"rank": 1, "team": "Florida"}]
}
```

`team` は raw の `name_en` / `short_name` / `aliases` と照合する。合わないものは ISSUES.md に出るので aliases を足す。
サイトは各チームの一番新しいランキングを表示し、同じ日付なら Clippd Scoreboard (NCAA 公式) を優先する。

## 収集 (collect/)

`collect/` のスクリプトで集め、`raw/d1/` を書き出す。順に:

```
cd data/colleges/collect
python3 schools.py         # NCAA Directory から D1 で男子/女子ゴルフ部のある大学 → schools.json
python3 collect_sites.py   # 各校の体育局公式サイト → sites/<slug>.json (ゴルフ部ページ・SNS・ロスター・コーチ)
python3 profiles.py        # 取得済みページから選手・コーチ個人のプロフィール URL (profile_url) を付ける
python3 rankings.py        # GCAA コーチ投票 (男子) と NCAA 選手権の最終順位 (男女) → ../rankings/
python3 history.py         # 過去シーズン (2016-17〜2025-26) のロスター・コーチ・専攻 → history/<slug>.json
python3 alumni.py          # Wikipedia のチーム別カテゴリからプロになった卒業生 → alumni/d1.json
python3 tour_links.py      # 卒業生の各ツアー公式プロフィールへのリンク → alumni/tour_links.json
python3 merge.py           # 上の結果を raw/d1/<slug>.json にまとめる
cd ../../.. && python3 data/scripts/build_colleges.py
```

- 必要: `pip install requests beautifulsoup4 lxml`。取得したページは `collect/.cache/` に保存 (git 管理外)。
- 取得はすべて `AthniDataBot` を名乗り、robots.txt に従い、同じサイトへは間隔をあけて1件ずつ。
- 出典と再利用条件:
  - **NCAA Directory** (どの大学がゴルフ部を持つか・カンファレンス・州・公式 URL): NCAA.org の規約は「内容の転載・転用には NCAA の書面の同意が必要」。使っているのは事実情報だけ。`reuse_status: unknown`。
  - **各校の体育局公式サイト** (ロスター・コーチ・SNS): 公開ページ。各サイトの規約は個別に確認していない。`unknown`。
  - **GCAA Coaches Poll** (gcaa.coach): 男子 D1 の Top 25。規約の記載なし。`unknown`。
  - **Wikipedia** (NCAA 選手権の最終順位・プロになった卒業生・チームのニックネーム): CC BY-SA 4.0。出典表示が必要。`ok`。
  - **ツアー公式サイト** (PGA TOUR・DP World Tour・LPGA・JGTO など): 規約で自動取得が禁止されているため、取得しない。成績は載せず、Wikipedia/Wikidata にある選手 ID からプロフィールへのリンクだけを作る。
- 体育局サイトの多くはクラウドからの接続を遮断する (Imperva) ため、collect_sites.py と history.py は ryu さんの Mac で実行した。
- 元選手の「その後」はロスターからの推定: 最後のシーズンが SR/GR なら卒業、その後ほかの D1 ロスターに載れば転校、それ以外は卒業前に退部。
  - **Clippd Scoreboard** (NCAA 公式ランキング): 規約がクローラー・自動取得を禁止しているため**取得していない**。サイトにはリンクのみ。
  - **WGCA (女子コーチ投票)**: サイトが自動アクセスを拒否するため未取得。女子の順位は NCAA 選手権の結果のみ。
- コーチ: 公式サイトのロスター/コーチ欄に出ている人のうち、ヘッドコーチ・アシスタント・ディレクター・オブ・オペレーション等。
  トレーナー・広報・栄養士などは除く。メール・電話は公式サイト (ロスター欄・スタッフディレクトリ) に載っているものだけ。
- 国: 出身地の表記から判定 (米国の州 → US)。日本出身は `JP`。
- プロになった卒業生: Wikipedia のチーム別カテゴリ (例: "Auburn Tigers men's golfers") の選手のうち、ツアーのカテゴリ
  (PGA Tour golfers, LPGA Tour golfers, Korn Ferry Tour golfers, European Tour golfers, LIV Golf players, Japan Golf Tour golfers など) に入っている人。
  Wikipedia に記事がある選手だけなので網羅的ではない。`final_college_year` は未収集。

## D2・D3 の収集

NCAA Directory の API はクラウドからのアクセスを拒否するので、D2・D3 の学校一覧は NCAA.com の学校ページから作る。

```
cd data/colleges/collect
python3 schools_ncaacom.py d2      # NCAA.com の全学校ページ → D2 の学校、体育局サイトのメニューから男子/女子ゴルフ部の有無
python3 rename_slugs.py <古い schools-d2.json> schools-d2.json   # 校名の付け方を変えて slug が変わったときだけ
ATHNI_DIVISION=d2 python3 collect_sites.py
ATHNI_DIVISION=d2 python3 history.py
ATHNI_DIVISION=d2 python3 alumni.py
ATHNI_DIVISION=d2 python3 merge.py      # raw/d2/ を書く (D1 も転校先が変わるので d1 も merge し直す)
ATHNI_DIVISION=d2 python3 verify.py     # 二重チェック → ../VERIFY-d2.md
cd ../../.. && python3 data/scripts/build_colleges.py
```

- `schools-<division>.json` が一覧、`schools-<division>-checked.json` は NCAA.com の全 D2/D3 校について「体育局サイトに届いたか・ゴルフ部が見つかったか」の記録。
- ゴルフ部の判定: 体育局サイトのトップのメニューにある男子/女子ゴルフのリンク。`/sports/golf` だけのときはそのページの表題で男女を決め、女子部と並んでいれば男子部。
  メニューがブラウザで組み立てられてリンクがないサイトは、よくある URL (`/sports/mens-golf` など) を試し、今季か昨季の選手がいるロスターがあるときだけ部があるとみなす。
  D1 の一部の学校 (Augusta、Francis Marion) は学校が D2 でもゴルフ部は D1 なので D1 にだけ入れる。
- 最新のロスターが 2024-25 より古いチーム (廃部・更新停止) は外す (`merge.py` の `OLDEST_ROSTER`、`DROPPED`)。
- コーチのメール: Sidearm のスタッフ名簿は、画面に出すアドレスを小さなスクリプト (firstHalf + "@" + secondHalf) で組み立てる。画面に出ているものと同じアドレスとして読む (D1 の Nuxt 版の emailUsername と同じ扱い)。
- 男女の選手が1つのロスターページに並ぶ学校は、ページの JSON-LD の性別 (M/F) で分ける。
- 体育局サイトの多く (D2 26校・D3 83校。CloudFront などがクラウドの IP を拒否) は、ryu の Mac で `mac_collect.py d2 d3` を実行して集める。
  結果は `mac-bundle/part-NN.txt` (60 KB ずつ) になるので、メッセージで送り、クラウド側で `mac_import.py` で戻してから `schools_ncaacom.py` を実行し直す。
  同じスクリプトが NCAA Directory の D2/D3 ゴルフ部一覧も保存するので、`verify.py` の学校数の照合に使える。

### 二重チェック (verify.py)

1. ロスターの全選手名・全コーチ名・メール (・電話の形) が、それを取ったページ (保存したコピー) に実際に出ているか。
2. 学年・国コード・メールの形、同じ選手の重複、男子と女子のロスターが同じ選手ばかりになっていないか (女子のページを男子として読む誤り)。
3. ランダムに選んだロスターページを取り直して読み直し、同じ選手一覧になるか。
4. チーム数を NCAA 公式のスポーツ実施校数 (2025-26 見込み) と比べ、GCAA ランキングの全チームが学校に結び付くか。
5. 最新ロスターが古いチームの一覧。

## NAIA・NJCAA (短大) の収集

NAIA と NJCAA の公式サイトは学校一覧を機械で読める形で出していないので、Wikipedia の加盟校リスト
(List_of_NAIA_institutions、List_of_NJCAA_Division_I/II/III_schools) から学校一覧を作る。

```
python3 schools_wiki.py naia     # 加盟校 → 各校の記事の Website → トップページの Athletics リンク → ゴルフ部の有無
python3 schools_wiki.py njcaa
ATHNI_DIVISION=naia python3 collect_sites.py && ATHNI_DIVISION=naia python3 history.py
ATHNI_DIVISION=naia python3 alumni.py && ATHNI_DIVISION=naia python3 merge.py
ATHNI_DIVISION=naia python3 verify.py
```

- NJCAA の D1/D2/D3 は学校の `njcaa_division` に残す (サイトの区分はまとめて NJCAA)。
- 体育局サイトがクラウドを拒否する学校 (NAIA 約70校、NJCAA 約230校) は未収集。Mac での収集は `mac_collect.py` を naia/njcaa に広げてから行う。
- NAIA・NJCAA には照合できる公式のゴルフ部数がないので、`verify.py` の学校数の照合は出さない。

## 現状

- 2026-10-05: NCAA Directory の D1 ゴルフ部 338校 (男子311・女子290 = 601チーム) を登録。
  - 体育局サイトの多く (約295校) はボット対策 (Imperva) でクラウドからのアクセスを拒否するため、それらは ryu の Mac から同じスクリプトで収集
    (同じ AthniDataBot を名乗り robots.txt に従う。ボット対策の回避はしていない)。
  - ロスター 579チーム (4,864人、日本出身 19人)、コーチ 575チーム、コーチのメールが載っているのは 301チーム、ゴルフ部の SNS 374チーム。
  - 取れなかった大学: Little Rock (robots.txt が全面不許可)、Missouri・Omaha・Tennessee Tech・Colgate (アクセス拒否・応答なし)。
- ランキング: GCAA コーチ投票 男子 Top 25 (2026-09-25)、NCAA 選手権 2026 最終順位 (男女各30校)、Golf Channel プレシーズン (男子)。
- プロになった卒業生: 137校・1,547人 (Wikipedia に記事のある選手のみ)。
- 取れていない項目の件数は ISSUES.md。
- 2026-12-26: D2 198校 (男子176・女子166チーム)、D3 236校 (男子213・女子195チーム) を追加 (NCAA 公式の実施校数は D2 男子205・女子192、D3 男子294・女子253。
  足りない分はほぼクラウドから読めない体育局サイトの学校)。ロスター 7,388人、コーチ 1,518人 (メール 771件)、元部員 (2016-17〜) 約2.2万人。
  二重チェックの結果は `VERIFY-d2.md` / `VERIFY-d3.md`。GCAA コーチ投票 男子 D2・D3 Top 25 (2026-11-06)。
- 同じ日の二重チェックで D1 の誤りも見つけて直した: Xavier・Butler・Furman・Georgia Southern・Iowa State の男子欄に女子のロスターが入っていた
  (男子のリンクの判定 `mens-golf` が `womens-golf` にも当たっていた)。この5校の男子は Mac での再収集まで「未収集」。
- 2026-12-26: NAIA 87校 (男子87・女子75チーム、ロースター1,594人)、NJCAA 25校 (男子25・女子13チーム、209人) を追加。二重チェックは `VERIFY-naia.md` / `VERIFY-njcaa.md` (ロースター・コーチ・メールは全件が元ページにあり、再取得も全件一致)。
