"""
Expand Divine Idle data to the 2.0 Cross-Mythology Pantheon Edition:
- 36 Gods & Demon Lords across Eastern (Tian/Fan/Xuan/You/Yao) + Greek + Norse + Egyptian + Japanese pantheons
- 108 Skills (every hero has Active + Personal Divine Ultimate + Passive, leveraging Domain/Revive/Shatter/Silence/Multi-hit/ResetOnKill)
- 34 Mythic Monsters & Bosses across 8 Chapters (240 stages)
- 5 Faction Resonances (including Yao) + 24 Cross-Mythology Synergies
Preserves all original 16 heroes, 32 skills, and 20 enemies so existing saves remain 100% compatible.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src" / "data"

# ---- Metadata upgrades for original 16 heroes ----
ORIG_UPGRADES = {
    "h_chiyan": ("天庭神道", "烈火焚天，一步不退！", "u_chiyan", "焚天炎獄鎚", "巨鎚引爆天地真火（2段），碎盾並強化自身反傷！",
                 [{"type": "damage", "target": "enemy_all", "coef": 1.65, "hits": 2, "shatter": True}, {"type": "shield", "target": "self", "coef": 0.35, "dur": 6}, {"type": "buff", "target": "self", "stat": "reflect", "value": 0.4, "dur": 5}]),
    "h_yaochi": ("天庭神道", "百鳥齊鳴，鳳羽再生！", "u_yaochi", "鳳凰涅槃歌", "展開鳳凰神光全隊大幅回血、淨化並賦予生命最低隊友不死庇護！",
                 [{"type": "cleanse", "target": "ally_all"}, {"type": "heal", "target": "ally_all", "coef": 1.6, "scaleMissing": 0.8}, {"type": "revive", "target": "ally_lowhp", "hpPct": 0.45, "dur": 10}]),
    "h_leiding": ("天庭神道", "天雷鼓震，劈你個措手不及！", "u_leiding", "雷部天鼓連轟", "3段狂雷轟擊單體，眩暈 2 秒並提升自身暴擊！",
                  [{"type": "damage", "target": "enemy_one", "coef": 2.9, "hits": 3}, {"type": "stun", "target": "enemy_one", "dur": 2.0}, {"type": "buff", "target": "self", "stat": "crit", "value": 0.25, "dur": 6}]),
    "h_yunjie": ("天庭神道", "天梯萬級，我為你點燈護路！", "u_yunjie", "萬燈星河護", "全隊護盾並縮短全員技能冷卻 2 秒！",
                 [{"type": "shield", "target": "ally_all", "coef": 0.16, "dur": 6}, {"type": "cdcut", "target": "ally_all", "value": 2.0}, {"type": "buff", "target": "ally_all", "stat": "def_pct", "value": 0.12, "dur": 6}]),
    "h_duee": ("佛門西天", "眾生皆苦，淨瓶甘露為汝洗塵。", "u_duee", "大慈淨蓮普渡", "全隊淨化回血，並賦予最虛弱隊友蓮華不死庇護！",
               [{"type": "cleanse", "target": "ally_all"}, {"type": "heal", "target": "ally_all", "coef": 1.4, "scaleMissing": 1.0}, {"type": "revive", "target": "ally_lowhp", "hpPct": 0.5, "dur": 10}]),
    "h_fumo": ("佛門西天", "金鐘不破，妖魔休想前進一步！", "u_fumo", "羅漢梵音鎮魔", "金鐘罩頂全體嘲諷，防禦暴增 45% 並沉默前排！",
               [{"type": "taunt", "target": "self", "dur": 5}, {"type": "shield", "target": "self", "coef": 0.42, "dur": 7}, {"type": "buff", "target": "self", "stat": "def_pct", "value": 0.45, "dur": 6}, {"type": "silence", "target": "enemy_one", "dur": 2.5}]),
    "h_banruo": ("佛門西天", "一聲當頭喝，大夢初醒！", "u_banruo", "般若金剛大喝", "雷音震懾單體造成重擊，定身 2.2 秒並沉默 2.5 秒！",
                 [{"type": "damage", "target": "enemy_one", "coef": 2.3}, {"type": "stun", "target": "enemy_one", "dur": 2.2}, {"type": "silence", "target": "enemy_one", "dur": 2.5}]),
    "h_puti": ("佛門西天", "接招啦！超級菩提連珠果！", "u_puti", "菩提佛果連彈", "3段翠綠菩提果連發，對半血以下殘血目標斬殺增傷！",
               [{"type": "damage", "target": "enemy_one", "coef": 2.3, "hits": 3, "execute": {"below": 0.4, "mult": 1.65}}]),
    "h_yujian": ("道門三清", "一劍光寒十九洲，萬劍歸宗！", "u_yujian", "星河萬劍絕殺", "3段萬劍星雨斬殺全場，對破綻目標額外 +55% 暴傷！",
                 [{"type": "damage", "target": "enemy_all", "coef": 2.2, "hits": 3, "vsExposed": 0.55}, {"type": "buff", "target": "self", "stat": "crit_dmg", "value": 0.4, "dur": 6}]),
    "h_fulu": ("道門三清", "太虛符起，乾坤定止！", "u_fulu", "天罡八卦鎖魂陣", "全場敵人定身 2 秒並沉默 2 秒，同時破甲 20%！",
               [{"type": "damage", "target": "enemy_all", "coef": 1.25}, {"type": "stun", "target": "enemy_all", "dur": 2.0}, {"type": "silence", "target": "enemy_all", "dur": 2.0}, {"type": "debuff", "target": "enemy_all", "stat": "def_pct", "value": -0.2, "dur": 6}]),
    "h_danlu": ("道門三清", "九轉仙丹出爐啦，快趁熱吃！", "u_danlu", "太清九轉神丹", "全隊大幅回血＋加盾＋減冷卻 1.5 秒！",
                [{"type": "heal", "target": "ally_all", "coef": 1.35, "scaleMissing": 1.3}, {"type": "shield", "target": "ally_all", "coef": 0.16, "dur": 6}, {"type": "cdcut", "target": "ally_all", "value": 1.5}]),
    "h_lingui": ("道門三清", "崑崙在背，山河永固！", "u_lingui", "崑崙神峰鎮嶽", "全隊獲得厚實玉盾，自身嘲諷並大幅提升防禦！",
                 [{"type": "taunt", "target": "self", "dur": 4}, {"type": "shield", "target": "ally_all", "coef": 0.18, "dur": 6}, {"type": "buff", "target": "self", "stat": "def_pct", "value": 0.35, "dur": 6}]),
    "h_fenyu": ("幽冥地府", "紫焰焚天，把你們全烤熟！", "u_fenyu", "九幽業火滅世", "2段紫焰吞噬全場，附帶猛烈業火灼燒 6 秒並引爆舊火！",
                [{"type": "detonate", "target": "enemy_all", "coef": 1.3}, {"type": "damage", "target": "enemy_all", "coef": 1.65, "hits": 2}, {"type": "dot", "target": "enemy_all", "coef": 0.5, "dur": 6}]),
    "h_panguan": ("幽冥地府", "硃筆一點，命數已盡！", "u_panguan", "生死簿絕命勾", "重創單體、破甲 35% 並沉默 3 秒！",
                  [{"type": "damage", "target": "enemy_one", "coef": 2.55, "hits": 2}, {"type": "debuff", "target": "enemy_one", "stat": "def_pct", "value": -0.35, "dur": 7}, {"type": "silence", "target": "enemy_one", "dur": 3.0}]),
    "h_yinhun": ("幽冥地府", "跟緊這盞白燈，別走散了。", "u_yinhun", "幽泉渡魂極速", "大幅治療最虛弱隊友、縮短冷卻 3 秒並加速 35%！",
                 [{"type": "heal", "target": "ally_lowhp", "coef": 2.4}, {"type": "cdcut", "target": "ally_lowhp", "value": 3.0}, {"type": "buff", "target": "ally_lowhp", "stat": "spd_pct", "value": 0.35, "dur": 6}]),
    "h_yecha": ("幽冥地府", "血月當空，後排一個也別想逃！", "u_yecha", "血月絕命五連爪", "無視嘲諷直切後排 4 段連爪，引爆灼燒且擊殺立即再動！",
                [{"type": "detonate", "target": "enemy_back", "coef": 1.7}, {"type": "damage", "target": "enemy_back", "coef": 2.4, "hits": 4, "resetOnKill": True}, {"type": "dot", "target": "enemy_back", "coef": 0.5, "dur": 5}]),
}

# ---- 20 New Cross-Mythology Legendary Deities & Demon Lords ----
NEW_HEROES = [
    # TIAN (+5)
    {
        "id": "h_nezha", "name": "哪吒", "title": "三壇海會大神", "pantheon": "天庭神道", "faction": "tian", "role": "striker", "rarity": "SSR",
        "quote": "混天綾捲八荒，乾坤圈破蒼穹！", "basic": "火尖槍", "active": "s_nezha_a", "ultimate": "u_nezha", "passive": "s_nezha_p",
        "lore": "腳踏風火輪、身纏混天綾的少年戰神，蓮花化身讓他在絕境中浴火重生。",
        "art": "2.5D chibi Nezha with twin buns, flowing red Armillary Sash, golden Universe Ring, flaming spear, wind-fire wheels",
        "basicIcon": "flaming spear thrust with red silk ribbon",
        "active_def": ("混天乾坤擊", 8, "紅綾捆敵並彈射乾坤圈造成 3 段傷害與灼燒，同時賦予自身蓮花化身重生庇護！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.25, "hits": 3}, {"type": "dot", "target": "enemy_all", "coef": 0.3, "dur": 4}, {"type": "revive", "target": "self", "hpPct": 0.5, "dur": 12}]),
        "ult_def": ("三頭六臂・焚海真火", "4段狂暴真火連擊全場、粉碎護盾，自身獲得蓮花重生與暴擊狂升！",
                    [{"type": "damage", "target": "enemy_all", "coef": 2.15, "hits": 4, "shatter": True}, {"type": "revive", "target": "self", "hpPct": 0.6, "dur": 15}, {"type": "buff", "target": "self", "stat": "crit", "value": 0.3, "dur": 6}]),
        "passive_def": ("蓮花化身", "自身攻擊 +14%、暴擊率 +12%。", [{"stat": "atk_pct", "value": 0.14, "scope": "self"}, {"stat": "crit", "value": 0.12, "scope": "self"}]),
    },
    {
        "id": "h_guanyu", "name": "關聖帝君", "title": "忠義武聖・伏魔大帝", "pantheon": "天庭神道", "faction": "tian", "role": "striker", "rarity": "SSR",
        "quote": "青龍偃月，義斬邪魔！", "basic": "偃月斬", "active": "s_guanyu_a", "ultimate": "u_guanyu", "passive": "s_guanyu_p",
        "lore": "手持青龍偃月刀鎮壓三界妖魔的武聖，刀落敵隕則氣勢如虹、連斬不止。",
        "art": "2.5D chibi Guan Yu martial god with green-gold armor, glowing Green Dragon Crescent Blade, spectral jade dragon",
        "basicIcon": "jade dragon glaive slash",
        "active_def": ("青龍偃月斬", 8, "喚出青龍刀氣 2 段重劈單體，對殘血敵人斬殺增傷；若擊殺敵人立刻刷新冷卻！",
                       [{"type": "damage", "target": "enemy_one", "coef": 2.35, "hits": 2, "execute": {"below": 0.45, "mult": 1.65}, "resetOnKill": True}]),
        "ult_def": ("威震華夏・神龍滅魔", "巨型青龍衝貫全場 3 段猛斬，碎盾破甲，擊殺立即刷新再戰！",
                    [{"type": "damage", "target": "enemy_all", "coef": 2.35, "hits": 3, "shatter": True, "resetOnKill": True}, {"type": "debuff", "target": "enemy_all", "stat": "def_pct", "value": -0.25, "dur": 6}]),
        "passive_def": ("春秋武魂", "全隊攻擊 +8%；自身暴擊傷害 +35%。", [{"stat": "atk_pct", "value": 0.08, "scope": "team"}, {"stat": "crit_dmg", "value": 0.35, "scope": "self"}]),
    },
    {
        "id": "h_mazu", "name": "天上聖母・媽祖", "title": "護海碧濤天后", "pantheon": "天庭神道", "faction": "tian", "role": "support", "rarity": "SSR",
        "quote": "碧海安瀾，慈光照徹萬里濤！", "basic": "海燈波", "active": "s_mazu_a", "ultimate": "u_mazu", "passive": "s_mazu_p",
        "lore": "執掌東海碧波與護航神燈的天后，怒濤擊退妖魔、聖光護佑萬民。",
        "art": "2.5D chibi Mazu goddess in ornate crimson-jade imperial robe with beaded crown, golden lantern, emerald ocean waves",
        "basicIcon": "jade sea wave with warm lantern light",
        "active_def": ("碧海驚濤護", 9, "捲起 3D 碧海巨浪衝擊全體敵人，同時淨化並治療全隊、張開厚盾！",
                       [{"type": "damage", "target": "enemy_all", "coef": 0.9}, {"type": "cleanse", "target": "ally_all"}, {"type": "heal", "target": "ally_all", "coef": 1.05, "scaleMissing": 0.8}, {"type": "shield", "target": "ally_all", "coef": 0.14, "dur": 5}]),
        "ult_def": ("東海碧濤聖域", "展開【東海碧濤聖域】10 秒（全隊防禦 +28%），全隊大回血、淨化並賜予護盾！",
                    [{"type": "domain", "target": "self", "domain": "eastsea", "name": "東海碧濤聖域", "dur": 10, "stat": "def_pct", "value": 0.28}, {"type": "cleanse", "target": "ally_all"}, {"type": "heal", "target": "ally_all", "coef": 1.65, "scaleMissing": 1.0}, {"type": "shield", "target": "ally_all", "coef": 0.22, "dur": 7}]),
        "passive_def": ("默娘庇佑", "全隊生命 +10%、治療量 +20%。", [{"stat": "hp_pct", "value": 0.10, "scope": "team"}, {"stat": "heal_pct", "value": 0.20, "scope": "self"}]),
    },
    {
        "id": "h_zeus", "name": "眾神之王・宙斯", "title": "奧林匹斯雷霆主宰", "pantheon": "希臘神系", "faction": "tian", "role": "striker", "rarity": "SSR",
        "quote": "跪拜於奧林匹斯神雷之下吧！", "basic": "雷矛", "active": "s_zeus_a", "ultimate": "u_zeus", "passive": "s_zeus_p",
        "lore": "來自希臘聖山的眾神之王，手持黃金雷霆長矛，一怒則萬雷撕裂長空。",
        "art": "2.5D chibi Zeus king of Olympus with white-gold toga, golden laurel crown, wielding a blazing 3D golden thunderbolt spear",
        "basicIcon": "blazing golden Greek thunderbolt spear",
        "active_def": ("奧林匹斯神雷", 9, "投擲黃金雷霆長矛 2 段貫穿全場，眩暈主目標並對破綻敵人造成毀滅暴擊！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.55, "hits": 2, "vsExposed": 0.35}, {"type": "stun", "target": "enemy_one", "dur": 1.6}]),
        "ult_def": ("奧林匹斯雷穹", "展開【奧林匹斯雷穹】10 秒（全隊暴擊率 +25%），萬道神雷 3 段轟炸全場並集體眩暈！",
                    [{"type": "domain", "target": "self", "domain": "olympus", "name": "奧林匹斯雷穹", "dur": 10, "stat": "crit", "value": 0.25}, {"type": "damage", "target": "enemy_all", "coef": 2.25, "hits": 3}, {"type": "stun", "target": "enemy_all", "dur": 1.5}]),
        "passive_def": ("天父神威", "全隊暴擊率 +10%；自身傷害 +14%。", [{"stat": "crit", "value": 0.10, "scope": "team"}, {"stat": "dmg_pct", "value": 0.14, "scope": "self"}]),
    },
    {
        "id": "h_amaterasu", "name": "天照大神", "title": "高天原烈日主宰", "pantheon": "高天原神系", "faction": "tian", "role": "support", "rarity": "SSR",
        "quote": "高天原之光，照耀八荒淨盡陰霾！", "basic": "八咫光", "active": "s_amaterasu_a", "ultimate": "u_amaterasu", "passive": "s_amaterasu_p",
        "lore": "高天原最高太陽女神，八咫鏡映照萬象，烈陽之光既可灼盡妖邪亦可治癒眾神。",
        "art": "2.5D chibi Amaterasu Japanese sun goddess in white-crimson ornate shrine robes with radiant golden sun halo and sacred Yata mirror",
        "basicIcon": "radiant golden solar mirror beam",
        "active_def": ("八咫烈日降臨", 9, "召出熾熱日輪灼燒全體敵人，同時治療全隊並讓全隊攻擊 +18%！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.1}, {"type": "dot", "target": "enemy_all", "coef": 0.35, "dur": 4}, {"type": "heal", "target": "ally_all", "coef": 0.9}, {"type": "buff", "target": "ally_all", "stat": "atk_pct", "value": 0.18, "dur": 6}]),
        "ult_def": ("高天原日輪域", "展開【高天原日輪域】10 秒（全隊攻擊 +26%），熾陽貫穿全場並大幅治療淨化全隊！",
                    [{"type": "domain", "target": "self", "domain": "takamagahara", "name": "高天原日輪域", "dur": 10, "stat": "atk_pct", "value": 0.26}, {"type": "damage", "target": "enemy_all", "coef": 1.85, "hits": 2}, {"type": "cleanse", "target": "ally_all"}, {"type": "heal", "target": "ally_all", "coef": 1.35}]),
        "passive_def": ("天岩戶神輝", "全隊速度 +8%、攻擊 +8%。", [{"stat": "spd_pct", "value": 0.08, "scope": "team"}, {"stat": "atk_pct", "value": 0.08, "scope": "team"}]),
    },
    # FAN (+4)
    {
        "id": "h_wukong", "name": "齊天大聖・孫悟空", "title": "鬥戰勝佛・美猴王", "pantheon": "佛門西天", "faction": "fan", "role": "striker", "rarity": "SSR",
        "quote": "吃俺老孫一棒！法天象地！", "basic": "如意棒", "active": "s_wukong_a", "ultimate": "u_wukong", "passive": "s_wukong_p",
        "lore": "大鬧天宮、西天取經成佛的齊天大聖，如意金箍棒可大可小，一棒碎盾裂地！",
        "art": "2.5D chibi Sun Wukong Monkey King in golden phoenix-feather crown, crimson-gold armor, wielding glowing Ruyi Jingu Bang staff on golden cloud",
        "basicIcon": "golden glowing Jingu Bang staff smash",
        "active_def": ("如意金箍・裂地轟", 8, "金箍棒極速巨化 3 段猛砸全場，直接粉碎敵人護盾，擊殺敵人立即刷新冷卻！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.65, "hits": 3, "shatter": True, "resetOnKill": True}]),
        "ult_def": ("法天象地・大鬧天宮", "5段齊天棍影毀天滅地，強制碎盾、對破綻目標額外 +45%，擊殺立即再動！",
                    [{"type": "damage", "target": "enemy_all", "coef": 2.6, "hits": 5, "shatter": True, "vsExposed": 0.45, "resetOnKill": True}, {"type": "buff", "target": "self", "stat": "atk_pct", "value": 0.3, "dur": 6}]),
        "passive_def": ("火眼金睛", "自身暴擊率 +15%、暴擊傷害 +35%、吸血 +8%。", [{"stat": "crit", "value": 0.15, "scope": "self"}, {"stat": "crit_dmg", "value": 0.35, "scope": "self"}, {"stat": "lifesteal", "value": 0.08, "scope": "self"}]),
    },
    {
        "id": "h_guanyin", "name": "觀世音菩薩", "title": "大慈大悲・南海慈尊", "pantheon": "佛門西天", "faction": "fan", "role": "support", "rarity": "SSR",
        "quote": "苦海無邊，萬丈佛光普渡眾生。", "basic": "楊柳露", "active": "s_guanyin_a", "ultimate": "u_guanyin", "passive": "s_guanyin_p",
        "lore": "尋聲救苦、慈悲為懷的南海菩薩，一掌佛光鎮邪、一滴甘露起死回生。",
        "art": "2.5D chibi Guanyin Bodhisattva in pearlescent white-gold robes floating on pink lotus with jade vase and radiant golden halo",
        "basicIcon": "golden lotus glow with healing dew",
        "active_def": ("萬丈佛光普渡", 10, "降下金色佛掌淨化全隊、大幅回血，並賦予最虛弱隊友不死復活庇護！",
                       [{"type": "cleanse", "target": "ally_all"}, {"type": "heal", "target": "ally_all", "coef": 1.35, "scaleMissing": 1.2}, {"type": "revive", "target": "ally_lowhp", "hpPct": 0.55, "dur": 12}]),
        "ult_def": ("西方極樂金蓮域", "展開【極樂金蓮淨土】10 秒（全隊防禦 +30%），巨型佛掌震壓敵陣並賦予全員護盾與復活護佑！",
                    [{"type": "domain", "target": "self", "domain": "pureland", "name": "極樂金蓮淨土", "dur": 10, "stat": "def_pct", "value": 0.30}, {"type": "damage", "target": "enemy_all", "coef": 1.4}, {"type": "cleanse", "target": "ally_all"}, {"type": "heal", "target": "ally_all", "coef": 1.8, "scaleMissing": 1.1}, {"type": "revive", "target": "ally_lowhp", "hpPct": 0.65, "dur": 14}]),
        "passive_def": ("千手慈航", "全隊防禦 +10%、生命 +10%、自身治療量 +25%。", [{"stat": "def_pct", "value": 0.10, "scope": "team"}, {"stat": "hp_pct", "value": 0.10, "scope": "team"}, {"stat": "heal_pct", "value": 0.25, "scope": "self"}]),
    },
    {
        "id": "h_dizang", "name": "地藏王菩薩", "title": "大願鎮獄・幽冥教主", "pantheon": "佛門西天", "faction": "fan", "role": "guard", "rarity": "SSR",
        "quote": "地獄不空，誓不成佛！", "basic": "金錫震", "active": "s_dizang_a", "ultimate": "u_dizang", "passive": "s_dizang_p",
        "lore": "身入幽冥度化萬魂的大願菩薩，金錫震地則萬鬼退散、自身金身不壞。",
        "art": "2.5D chibi Ksitigarbha Bodhisattva in ornate crimson-gold kasaya with golden lotus crown, ringed khakkhara staff and glowing wish jewel",
        "basicIcon": "golden monk staff with sacred jewel aura",
        "active_def": ("地獄不空・大願金身", 9, "嘲諷全體敵人 4 秒、自身獲得超厚護盾與不死重生，並反彈 35% 傷害！",
                       [{"type": "taunt", "target": "self", "dur": 4}, {"type": "shield", "target": "self", "coef": 0.36, "dur": 6}, {"type": "buff", "target": "self", "stat": "reflect", "value": 0.35, "dur": 5}, {"type": "revive", "target": "self", "hpPct": 0.45, "dur": 10}]),
        "ult_def": ("佛光鎮九幽", "佛掌鎮壓全場並沉默敵方 2.5 秒，全隊加盾且自身反傷提升 50%！",
                    [{"type": "damage", "target": "enemy_all", "coef": 1.45}, {"type": "silence", "target": "enemy_all", "dur": 2.5}, {"type": "shield", "target": "ally_all", "coef": 0.24, "dur": 7}, {"type": "buff", "target": "self", "stat": "reflect", "value": 0.5, "dur": 6}]),
        "passive_def": ("摩尼寶珠", "全隊防禦 +12%；自身反彈 20% 傷害。", [{"stat": "def_pct", "value": 0.12, "scope": "team"}, {"stat": "reflect", "value": 0.20, "scope": "self"}]),
    },
    {
        "id": "h_athena", "name": "雅典娜", "title": "智慧與勝利女戰神", "pantheon": "希臘神系", "faction": "fan", "role": "guard", "rarity": "SSR",
        "quote": "以埃癸斯聖盾起誓，勝利必屬吾等！", "basic": "勝利槍", "active": "s_athena_a", "ultimate": "u_athena", "passive": "s_athena_p",
        "lore": "希臘奧林匹斯的智慧女戰神，左手黃金埃癸斯神盾護佑眾神，右手勝利長槍洞穿敵陣。",
        "art": "2.5D chibi Athena goddess of wisdom in white-gold Greek battle dress, golden crested helm, Aegis shield and radiant golden spear",
        "basicIcon": "golden Greek spear and Aegis shield crest",
        "active_def": ("埃癸斯聖盾陣", 9, "展開黃金聖盾穹頂守護全隊，嘲諷敵人並以勝利光槍沉默敵方主將 2.5 秒！",
                       [{"type": "taunt", "target": "self", "dur": 4}, {"type": "shield", "target": "ally_all", "coef": 0.22, "dur": 6}, {"type": "damage", "target": "enemy_one", "coef": 1.45}, {"type": "silence", "target": "enemy_one", "dur": 2.5}]),
        "ult_def": ("雅典娜的驚嘆", "勝利光槍 3 段齊射破甲全場，全隊獲超厚黃金聖盾並縮短冷卻 2 秒！",
                    [{"type": "damage", "target": "enemy_all", "coef": 1.85, "hits": 3}, {"type": "shield", "target": "ally_all", "coef": 0.3, "dur": 7}, {"type": "cdcut", "target": "ally_all", "value": 2.0}]),
        "passive_def": ("智慧神諭", "全隊防禦 +10%、生命 +8%、暴擊 +6%。", [{"stat": "def_pct", "value": 0.10, "scope": "team"}, {"stat": "hp_pct", "value": 0.08, "scope": "team"}, {"stat": "crit", "value": 0.06, "scope": "team"}]),
    },
    # XUAN (+4)
    {
        "id": "h_laojun", "name": "太上老君", "title": "道德天尊・道祖", "pantheon": "道門三清", "faction": "xuan", "role": "controller", "rarity": "SSR",
        "quote": "一生二、二生三，八卦爐起煉乾坤！", "basic": "拂塵道氣", "active": "s_laojun_a", "ultimate": "u_laojun", "passive": "s_laojun_p",
        "lore": "居兜率宮執掌八卦紫金爐的道門至尊，太極兩儀流轉間能定乾坤、煉萬物。",
        "art": "2.5D chibi Taishang Laojun Taoist patriarch with white beard, glowing Taiji yin-yang halo, silver horsetail whisk and golden alchemy furnace",
        "basicIcon": "glowing cyan-gold taiji yin-yang orb",
        "active_def": ("紫金八卦煉化", 10, "太極雙魚鎮壓全場造成傷害並眩暈 1.8 秒，同時替全隊縮短冷卻 2 秒！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.25}, {"type": "stun", "target": "enemy_all", "dur": 1.8}, {"type": "cdcut", "target": "ally_all", "value": 2.0}]),
        "ult_def": ("太極乾坤道域", "立體陰陽太極與紫金爐傾倒三昧真火，全場沉默 3 秒＋灼燒，並讓全隊冷卻 −3 秒！",
                    [{"type": "damage", "target": "enemy_all", "coef": 1.9, "hits": 2}, {"type": "dot", "target": "enemy_all", "coef": 0.45, "dur": 5}, {"type": "silence", "target": "enemy_all", "dur": 3.0}, {"type": "cdcut", "target": "ally_all", "value": 3.0}]),
        "passive_def": ("道法自然", "全隊攻擊 +8%、速度 +10%。", [{"stat": "atk_pct", "value": 0.08, "scope": "team"}, {"stat": "spd_pct", "value": 0.10, "scope": "team"}]),
    },
    {
        "id": "h_tongtian", "name": "通天教主", "title": "上清靈寶・截教至尊", "pantheon": "道門三清", "faction": "xuan", "role": "striker", "rarity": "SSR",
        "quote": "非銅非鐵亦非鋼，誅仙四劍起！", "basic": "青萍劍", "active": "s_tongtian_a", "ultimate": "u_tongtian", "passive": "s_tongtian_p",
        "lore": "執掌天下第一殺陣「誅仙劍陣」的截教聖人，四劍齊出則萬仙避退。",
        "art": "2.5D chibi Tongtian Jiaozhu grand swordmaster in midnight-blue and crimson-gold Taoist robes surrounded by four giant mythical Zhuxian swords",
        "basicIcon": "four crossed mythical cyan-crimson swords",
        "active_def": ("誅仙四劍牢", 9, "誅、戮、陷、絕四把巨劍斜插四方 4 段瞬切全場，破甲並重創破綻目標！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.7, "hits": 4, "vsExposed": 0.45}, {"type": "debuff", "target": "enemy_all", "stat": "def_pct", "value": -0.22, "dur": 6}]),
        "ult_def": ("誅仙劍域・萬劍絕滅", "展開【誅仙四劍域】10 秒（全隊暴傷 +45%），4 段毀滅劍網碎盾斬殺全場！",
                    [{"type": "domain", "target": "self", "domain": "zhuxian", "name": "誅仙四劍域", "dur": 10, "stat": "crit_dmg", "value": 0.45}, {"type": "damage", "target": "enemy_all", "coef": 2.55, "hits": 4, "shatter": True, "vsExposed": 0.5}]),
        "passive_def": ("截教劍道", "自身攻擊 +16%、暴擊 +12%、暴擊傷害 +30%。", [{"stat": "atk_pct", "value": 0.16, "scope": "self"}, {"stat": "crit", "value": 0.12, "scope": "self"}, {"stat": "crit_dmg", "value": 0.30, "scope": "self"}]),
    },
    {
        "id": "h_odin", "name": "奧丁", "title": "阿斯嘉德眾神之父", "pantheon": "北歐神系", "faction": "xuan", "role": "controller", "rarity": "SSR",
        "quote": "以世界樹之名，昆古尼爾必中！", "basic": "盧恩槍芒", "active": "s_odin_a", "ultimate": "u_odin", "passive": "s_odin_p",
        "lore": "端坐北歐神域王座的智慧獨眼之神，雙鴉隨侍、永恆之槍昆古尼爾一旦擲出絕不落空。",
        "art": "2.5D chibi Odin Allfather with golden eyepatch, silver-blue Norse royal cloak, twin ravens, glowing Gungnir spear and golden World Tree runes",
        "basicIcon": "glowing Norse spear Gungnir with ice-gold runes",
        "active_def": ("昆古尼爾・必中貫穿", 9, "展開世界樹金枝投出永恆之槍貫穿全場，粉碎護盾並沉默全體敵人 2.5 秒！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.45, "shatter": True}, {"type": "silence", "target": "enemy_all", "dur": 2.5}, {"type": "debuff", "target": "enemy_all", "stat": "def_pct", "value": -0.2, "dur": 6}]),
        "ult_def": ("阿斯嘉德星霜域", "展開【阿斯嘉德星霜域】10 秒（全隊速度 +28%），神槍 3 段貫穿並賦予我方最弱者不死護佑！",
                    [{"type": "domain", "target": "self", "domain": "asgard", "name": "阿斯嘉德星霜域", "dur": 10, "stat": "spd_pct", "value": 0.28}, {"type": "damage", "target": "enemy_all", "coef": 2.2, "hits": 3, "shatter": True}, {"type": "revive", "target": "ally_lowhp", "hpPct": 0.5, "dur": 12}]),
        "passive_def": ("智慧之泉", "全隊暴擊 +8%、速度 +10%。", [{"stat": "crit", "value": 0.08, "scope": "team"}, {"stat": "spd_pct", "value": 0.10, "scope": "team"}]),
    },
    {
        "id": "h_susanoo", "name": "須佐之男", "title": "海原嵐神・斬蛇劍豪", "pantheon": "高天原神系", "faction": "xuan", "role": "striker", "rarity": "SSR",
        "quote": "天叢雲出鞘，八岐嵐斬裂蒼海！", "basic": "十拳劍", "active": "s_susanoo_a", "ultimate": "u_susanoo", "passive": "s_susanoo_p",
        "lore": "斬殺八岐大蛇、得神劍天叢雲的狂傲嵐神，劍出則風暴捲海、連斬不斷。",
        "art": "2.5D chibi Susanoo Japanese storm sword god with wild indigo hair, tempest blue-white samurai armor, wielding glowing Kusanagi lightning katana",
        "basicIcon": "swirling storm blue katana slash",
        "active_def": ("天叢雲・八岐嵐斬", 8, "召喚暴風龍捲對單體施展 4 段高速嵐斬，若擊殺敵人立即刷新冷卻再斬！",
                       [{"type": "damage", "target": "enemy_one", "coef": 2.45, "hits": 4, "resetOnKill": True}]),
        "ult_def": ("須佐嵐神・斷海絕斬", "巨型海藍風暴席捲全場 5 段嵐斬，破甲 25% 且擊殺刷新冷卻！",
                    [{"type": "damage", "target": "enemy_all", "coef": 2.4, "hits": 5, "resetOnKill": True}, {"type": "debuff", "target": "enemy_all", "stat": "def_pct", "value": -0.25, "dur": 6}]),
        "passive_def": ("海原狂嵐", "自身速度 +15%、暴擊率 +14%。", [{"stat": "spd_pct", "value": 0.15, "scope": "self"}, {"stat": "crit", "value": 0.14, "scope": "self"}]),
    },
    # YOU (+3)
    {
        "id": "h_yanluo", "name": "十殿閻羅王", "title": "幽冥天子・生死裁決", "pantheon": "幽冥地府", "faction": "you", "role": "controller", "rarity": "SSR",
        "quote": "三更鎖魂，誰敢留汝至五更！", "basic": "冥印", "active": "s_yanluo_a", "ultimate": "u_yanluo", "passive": "s_yanluo_p",
        "lore": "統領十殿地府、掌管三界生死簿的幽冥大帝，空間裂開處萬魂臣服。",
        "art": "2.5D chibi King Yama lord of underworld with imperial flat bead crown, black-crimson dragon robe, floating Book of Life and Death and purple vortex",
        "basicIcon": "crimson-purple underworld judgment seal",
        "active_def": ("生死簿・黑洞吞魂", 9, "撕開幽冥黑洞漩渦吞噬全場敵人，引爆灼燒並附帶新業火與破甲 25%！",
                       [{"type": "detonate", "target": "enemy_all", "coef": 1.35}, {"type": "damage", "target": "enemy_all", "coef": 1.35}, {"type": "dot", "target": "enemy_all", "coef": 0.4, "dur": 5}, {"type": "debuff", "target": "enemy_all", "stat": "def_pct", "value": -0.25, "dur": 6}]),
        "ult_def": ("幽冥生死輪迴域", "展開【幽冥生死輪迴域】10 秒（全隊吸血 +18%），黑洞超新星爆裂斬殺殘血並沉默全場！",
                    [{"type": "domain", "target": "self", "domain": "underworld", "name": "幽冥生死輪迴域", "dur": 10, "stat": "lifesteal", "value": 0.18}, {"type": "damage", "target": "enemy_all", "coef": 2.2, "hits": 2, "execute": {"below": 0.35, "mult": 1.8}}, {"type": "silence", "target": "enemy_all", "dur": 2.5}]),
        "passive_def": ("閻羅威儀", "全隊造成傷害 +10%、吸血 +6%。", [{"stat": "dmg_pct", "value": 0.10, "scope": "team"}, {"stat": "lifesteal", "value": 0.06, "scope": "team"}]),
    },
    {
        "id": "h_wuchang", "name": "黑白無常", "title": "拘魂雙使・一見生財", "pantheon": "幽冥地府", "faction": "you", "role": "striker", "rarity": "SR",
        "quote": "白扇引路、黑鏈鎖魂，雙雙捉拿！", "basic": "哭喪勾", "active": "s_wuchang_a", "ultimate": "u_wuchang", "passive": "s_wuchang_p",
        "lore": "謝必安與范無救兩位形影不離的陰間雙使，一人勾魂、一人鎖鏈，聯手專切敵方後排。",
        "art": "2.5D chibi Black and White Impermanence twin spirits, tall white/black hats, glowing spirit fan and dark iron soul-binding chains",
        "basicIcon": "intertwined white fan and dark iron soul chain",
        "active_def": ("雙生鎖魂鐵鏈", 8, "鐵鏈無視嘲諷鎖定後排 2 段重擊、眩暈 1.8 秒並附帶魂火灼燒！",
                       [{"type": "damage", "target": "enemy_back", "coef": 1.85, "hits": 2}, {"type": "stun", "target": "enemy_back", "dur": 1.8}, {"type": "dot", "target": "enemy_back", "coef": 0.35, "dur": 4}]),
        "ult_def": ("陰陽勾魂雙連絕", "黑鏈白扇 4 段合擊後排並引爆全部灼燒，同時替全隊加速 20%！",
                    [{"type": "detonate", "target": "enemy_back", "coef": 1.8}, {"type": "damage", "target": "enemy_back", "coef": 2.4, "hits": 4}, {"type": "buff", "target": "ally_all", "stat": "spd_pct", "value": 0.2, "dur": 6}]),
        "passive_def": ("一見生財", "全隊速度 +8%；自身攻擊 +12%。", [{"stat": "spd_pct", "value": 0.08, "scope": "team"}, {"stat": "atk_pct", "value": 0.12, "scope": "self"}]),
    },
    {
        "id": "h_anubis", "name": "阿努比斯", "title": "冥界審判・真理天秤", "pantheon": "埃及神系", "faction": "you", "role": "striker", "rarity": "SSR",
        "quote": "將汝之心放上天秤，接受冥界審判！", "basic": "死神鐮刃", "active": "s_anubis_a", "ultimate": "u_anubis", "passive": "s_anubis_p",
        "lore": "來自古埃及尼羅河彼岸的胡狼頭冥神，以真理之羽秤量靈魂，罪孽沉重者瞬間化為流沙。",
        "art": "2.5D chibi Anubis Egyptian jackal god in obsidian-and-gold pharaoh armor holding glowing golden Scales of Ma'at and emerald Ankh staff",
        "basicIcon": "golden Egyptian scales and purple sand blade",
        "active_def": ("真理天秤・沙暴處刑", 9, "黃金天秤傾斜審判單體 2 段重擊，血量低於 45% 觸發雙倍斬殺，並賦予自身不死庇護！",
                       [{"type": "damage", "target": "enemy_one", "coef": 2.25, "hits": 2, "execute": {"below": 0.45, "mult": 2.0}}, {"type": "revive", "target": "self", "hpPct": 0.45, "dur": 10}]),
        "ult_def": ("冥王審判・滅世沙暴", "暗金沙暴吞噬全場 3 段重擊，對低血量敵人 2.1 倍斬殺且擊殺立刻刷新再動！",
                    [{"type": "damage", "target": "enemy_all", "coef": 2.15, "hits": 3, "execute": {"below": 0.4, "mult": 2.1}, "resetOnKill": True}, {"type": "dot", "target": "enemy_all", "coef": 0.4, "dur": 5}]),
        "passive_def": ("亡靈守護", "自身攻擊 +15%、吸血 +12%。", [{"stat": "atk_pct", "value": 0.15, "scope": "self"}, {"stat": "lifesteal", "value": 0.12, "scope": "self"}]),
    },
    # YAO (+4 — brand new collectible 5th faction: 神魔霸主!)
    {
        "id": "h_thor", "name": "雷神・索爾", "title": "阿斯嘉德狂雷戰神", "pantheon": "北歐神系", "faction": "yao", "role": "guard", "rarity": "SSR",
        "quote": "妙爾尼爾！粉碎眼前一切阻礙！", "basic": "雷鎚猛擊", "active": "s_thor_a", "ultimate": "u_thor", "passive": "s_thor_p",
        "lore": "揮舞雷神之鎚妙爾尼爾的北歐第一猛將，豪爽無畏、每一擊都帶碎盾狂雷。",
        "art": "2.5D chibi Thor Norse thunder god with winged silver helmet, crimson cape, crackling blue-white lightning and glowing Mjolnir warhammer",
        "basicIcon": "crackling Norse hammer Mjolnir strike",
        "active_def": ("妙爾尼爾迴旋轟", 9, "迴旋飛擲雷神之鎚 2 段橫掃全場，粉碎護盾、眩暈主目標並為自身加盾嘲諷！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.35, "hits": 2, "shatter": True}, {"type": "stun", "target": "enemy_one", "dur": 1.8}, {"type": "taunt", "target": "self", "dur": 4}, {"type": "shield", "target": "self", "coef": 0.28, "dur": 6}]),
        "ult_def": ("諸神黃昏・蒼穹雷鎚", "超巨雷神之鎚從天轟落 3 段狂雷爆破，碎盾並眩暈全場 1.6 秒！",
                    [{"type": "damage", "target": "enemy_all", "coef": 2.2, "hits": 3, "shatter": True}, {"type": "stun", "target": "enemy_all", "dur": 1.6}, {"type": "shield", "target": "self", "coef": 0.36, "dur": 7}]),
        "passive_def": ("雷霆戰血", "自身生命 +18%、防禦 +15%、反彈 15% 傷害。", [{"stat": "hp_pct", "value": 0.18, "scope": "self"}, {"stat": "def_pct", "value": 0.15, "scope": "self"}, {"stat": "reflect", "value": 0.15, "scope": "self"}]),
    },
    {
        "id": "h_niumowang", "name": "平天大聖・牛魔王", "title": "翠雲山妖界巨擘", "pantheon": "上古妖魔", "faction": "yao", "role": "guard", "rarity": "SSR",
        "quote": "哈哈哈哈！吃我平天大聖一記蠻牛裂地！", "basic": "混鐵棍", "active": "s_niumowang_a", "ultimate": "u_niumowang", "passive": "s_niumowang_p",
        "lore": "與孫悟空結義的妖界七大聖之首，力拔山河、皮粗肉厚，一人能扛下整支天兵天將。",
        "art": "2.5D chibi Bull Demon King with giant curved golden bull horns, crimson-gold heavy armor, flaming nose ring and massive black iron cudgel",
        "basicIcon": "massive iron cudgel ground smash",
        "active_def": ("蠻牛裂地衝鋒", 9, "狂衝撞飛全體敵人、強制嘲諷 4 秒，自身獲超厚護盾與反傷 35%！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.25}, {"type": "taunt", "target": "self", "dur": 4}, {"type": "shield", "target": "self", "coef": 0.38, "dur": 6}, {"type": "buff", "target": "self", "stat": "reflect", "value": 0.35, "dur": 5}]),
        "ult_def": ("平天大聖・崩山震", "3段地裂轟擊碎盾並減低敵方全體攻擊 25%，全隊共享護盾！",
                    [{"type": "damage", "target": "enemy_all", "coef": 1.9, "hits": 3, "shatter": True}, {"type": "debuff", "target": "enemy_all", "stat": "atk_pct", "value": -0.25, "dur": 6}, {"type": "shield", "target": "ally_all", "coef": 0.24, "dur": 7}]),
        "passive_def": ("金剛牛皮", "全隊生命 +10%；自身防禦 +22%。", [{"stat": "hp_pct", "value": 0.10, "scope": "team"}, {"stat": "def_pct", "value": 0.22, "scope": "self"}]),
    },
    {
        "id": "h_xingtian", "name": "戰神・刑天", "title": "舞干戚・太古不屈魔神", "pantheon": "上古妖魔", "faction": "yao", "role": "striker", "rarity": "SSR",
        "quote": "猛志固常在！干戚舞處天地崩！", "basic": "巨斧猛劈", "active": "s_xingtian_a", "ultimate": "u_xingtian", "passive": "s_xingtian_p",
        "lore": "與天帝爭神不屈的上古戰神，巨斧與神盾揮舞間能斬開虛空裂隙，越戰越狂。",
        "art": "2.5D chibi Xingtian ancient war deity with blazing fiery warrior totem chest face, colossal crimson battleaxe and bronze war shield",
        "basicIcon": "crimson war axe rift cleave",
        "active_def": ("干戚裂空斬", 8, "雙斧撕裂空間 2 段狂劈全場，強制碎盾並大幅吸血續戰！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.65, "hits": 2, "shatter": True}, {"type": "buff", "target": "self", "stat": "lifesteal", "value": 0.25, "dur": 5}]),
        "ult_def": ("渾沌魔淵・不屈戰魂", "展開【渾沌魔淵域】10 秒（全隊傷害 +24%），3段空間裂斬並賜予自身不死重生！",
                    [{"type": "domain", "target": "self", "domain": "chaos", "name": "渾沌魔淵域", "dur": 10, "stat": "dmg_pct", "value": 0.24}, {"type": "damage", "target": "enemy_all", "coef": 2.45, "hits": 3, "shatter": True}, {"type": "revive", "target": "self", "hpPct": 0.55, "dur": 12}]),
        "passive_def": ("猛志常在", "自身攻擊 +18%、吸血 +10%、暴傷 +25%。", [{"stat": "atk_pct", "value": 0.18, "scope": "self"}, {"stat": "lifesteal", "value": 0.10, "scope": "self"}, {"stat": "crit_dmg", "value": 0.25, "scope": "self"}]),
    },
    {
        "id": "h_daji", "name": "九尾妖后・妲己", "title": "青丘絕世妖妃", "pantheon": "上古妖魔", "faction": "yao", "role": "controller", "rarity": "SR",
        "quote": "嘻嘻，眼神別移開喔～迷失在九尾幻焰裡吧！", "basic": "魅狐火", "active": "s_daji_a", "ultimate": "u_daji", "passive": "s_daji_p",
        "lore": "青丘九尾狐族之主，一笑傾城、一舞亂神，粉紫狐火既能焚心更能封鎖敵軍神通。",
        "art": "2.5D chibi Daji nine-tailed fox queen in regal crimson-gold palace silk with nine luminous rose-violet fox tails and floating spirit flames",
        "basicIcon": "enchanting rose-violet fox fire orb",
        "active_def": ("傾城九尾幻焰", 9, "九尾狐火席捲全場造成灼燒，沉默全體敵人 2 秒並降低敵方攻擊 18%！",
                       [{"type": "damage", "target": "enemy_all", "coef": 1.15}, {"type": "dot", "target": "enemy_all", "coef": 0.4, "dur": 5}, {"type": "silence", "target": "enemy_all", "dur": 2.0}, {"type": "debuff", "target": "enemy_all", "stat": "atk_pct", "value": -0.18, "dur": 6}]),
        "ult_def": ("青丘迷夢・焚心引爆", "引爆全場所有灼燒並 2 段幻焰重創，沉默敵方全體 3 秒！",
                    [{"type": "detonate", "target": "enemy_all", "coef": 1.65}, {"type": "damage", "target": "enemy_all", "coef": 1.75, "hits": 2}, {"type": "silence", "target": "enemy_all", "dur": 3.0}]),
        "passive_def": ("傾國妖媚", "全隊造成傷害 +8%、暴擊率 +6%。", [{"stat": "dmg_pct", "value": 0.08, "scope": "team"}, {"stat": "crit", "value": 0.06, "scope": "team"}]),
    },
]

# ---- 14 New Cross-Mythology Monsters & Epic Bosses + 3 New Chapters ----
NEW_ENEMIES = [
    {"id": "e_baigu", "name": "白骨夫人", "faction": "you", "arch": "caster", "art": "chibi white-bone demon lady with bone fan and eerie blue flame"},
    {"id": "e_zhizhu", "name": "盤絲蜘蛛精", "faction": "yao", "arch": "swarm", "art": "chibi spider spirit maiden with violet silk threads and cute fierce fangs"},
    {"id": "e_honghaier", "name": "聖嬰・紅孩兒", "faction": "yao", "arch": "brute", "art": "chibi fiery demon boy with red topknots, fire spear and samadhi flame ring"},
    {"id": "b_liuer", "name": "六耳獼猴", "faction": "yao", "arch": "boss", "art": "chibi six-eared shadow monkey king with dark-violet armor and lightning iron staff"},
    {"id": "e_medusa", "name": "蛇髮美杜莎", "faction": "yao", "arch": "caster", "art": "chibi Greek gorgon Medusa with emerald snake hair and glowing petrifying eyes"},
    {"id": "e_cerberus", "name": "三頭地獄犬", "faction": "you", "arch": "swarm", "art": "chibi three-headed flaming hellhound Cerberus with obsidian-gold collar"},
    {"id": "e_frostgiant", "name": "約頓寒霜巨人", "faction": "xuan", "arch": "brute", "art": "chibi Norse frost giant warrior wielding glowing glacier battleaxe"},
    {"id": "b_fenrir", "name": "噬天魔狼・芬里爾", "faction": "yao", "arch": "boss", "art": "chibi colossal Norse wolf Fenrir breaking golden chains with glacial lightning aura"},
    {"id": "e_sphinx", "name": "金字塔斯芬克斯", "faction": "tian", "arch": "brute", "art": "chibi Egyptian winged golden lion Sphinx with pharaoh headdress"},
    {"id": "e_shuten", "name": "大江山・酒吞童子", "faction": "yao", "arch": "brute", "art": "chibi Japanese oni demon king with crimson horns, giant sake gourd and spiked kanabo"},
    {"id": "e_xiangliu", "name": "相柳九頭妖蛇", "faction": "you", "arch": "caster", "art": "chibi nine-headed toxic jade hydra serpent spirit from Shan Hai Jing"},
    {"id": "e_valkyrie_shadow", "name": "墮落女武神", "faction": "tian", "arch": "swarm", "art": "chibi dark-winged fallen Valkyrie wielding violet rune spear"},
    {"id": "b_yamata", "name": "八岐大蛇", "faction": "yao", "arch": "boss", "art": "chibi epic eight-headed Japanese storm dragon-serpent Yamata no Orochi with crimson lightning"},
    {"id": "b_luohou", "name": "太古魔祖・羅睺", "faction": "you", "arch": "boss", "art": "chibi primordial chaos demon ancestor Rahu surrounded by dark-gold black hole vortex"},
]

NEW_CHAPTERS = [
    {"id": "c6", "name": "西遊妖域・火焰山", "stages": 30, "enemies": ["e_baigu", "e_zhizhu", "e_honghaier"], "boss": "b_liuer", "bg": "blazing volcanic Flaming Mountain celestial canyon"},
    {"id": "c7", "name": "奧林匹斯・北歐裂界", "stages": 30, "enemies": ["e_medusa", "e_cerberus", "e_frostgiant", "e_valkyrie_shadow"], "boss": "b_fenrir", "bg": "split realm of sunlit Olympus marble temple and aurora Asgard Bifrost"},
    {"id": "c8", "name": "高天原・尼羅終戰", "stages": 30, "enemies": ["e_sphinx", "e_shuten", "e_xiangliu"], "boss": "b_yamata", "bg": "grand cosmic convergence of golden Egyptian pyramids and floating vermilion Takamagahara torii"},
]

NEW_PAIRS = [
    {"id": "p_danao", "name": "大鬧天宮", "heroes": ["h_wukong", "h_nezha"], "desc": "暴擊率 +12%、傷害 +10%（齊天大聖與哪吒雙戰神齊發）", "fx": {"crit": 0.12, "dmg_pct": 0.10}},
    {"id": "p_leishen", "name": "諸神雷霆", "heroes": ["h_zeus", "h_thor"], "desc": "全隊攻擊 +12%、眩暈時間 +0.4 秒（希臘與北歐雙雷神共鳴）", "fx": {"atk_pct": 0.12, "stunPlus": 0.4}},
    {"id": "p_cihang", "name": "大慈大願", "heroes": ["h_guanyin", "h_dizang"], "desc": "治療量 +25%、護盾量 +25%（佛門雙菩薩守護）", "fx": {"healMult": 0.25, "shieldMult": 0.25}},
    {"id": "p_sanqing", "name": "太清誅仙", "heroes": ["h_laojun", "h_tongtian"], "desc": "冷卻 −12%、暴傷 +25%（三清道祖與誅仙劍聖合道）", "fx": {"cdr": 0.12, "crit_dmg": 0.25}},
    {"id": "p_mingjie", "name": "雙界冥主", "heroes": ["h_yanluo", "h_anubis"], "desc": "持續傷害 +45%、吸血 +8%（東西方兩大冥王審判）", "fx": {"dotMult": 0.45, "lifesteal": 0.08}},
    {"id": "p_gaotian", "name": "高天雙神", "heroes": ["h_amaterasu", "h_susanoo"], "desc": "全隊速度 +12%、攻擊 +10%（日輪天照與嵐神須佐）", "fx": {"spd_pct": 0.12, "atk_pct": 0.10}},
    {"id": "p_wusheng", "name": "義膽武神", "heroes": ["h_guanyu", "h_athena"], "desc": "全隊防禦 +12%、暴擊 +10%（武聖關羽與智慧女戰神）", "fx": {"def_pct": 0.12, "crit": 0.10}},
    {"id": "p_beiou", "name": "阿斯嘉德", "heroes": ["h_odin", "h_thor"], "desc": "全隊生命 +12%、冷卻 −10%（奧丁與索爾父子齊心）", "fx": {"hp_pct": 0.12, "cdr": 0.10}},
    {"id": "p_xila", "name": "奧林匹斯", "heroes": ["h_zeus", "h_athena"], "desc": "全隊傷害 +10%、護盾量 +25%（眾神之王與女戰神）", "fx": {"dmg_pct": 0.10, "shieldMult": 0.25}},
    {"id": "p_jieyi", "name": "花果結義", "heroes": ["h_wukong", "h_niumowang"], "desc": "全隊攻擊 +10%、生命 +12%（齊天與平天兩大聖）", "fx": {"atk_pct": 0.10, "hp_pct": 0.12}},
    {"id": "p_bihai", "name": "碧海安瀾", "heroes": ["h_mazu", "h_guanyin"], "desc": "治療量 +30%、全隊防禦 +8%（雙慈母護佑蒼生）", "fx": {"healMult": 0.30, "def_pct": 0.08}},
    {"id": "p_difu", "name": "地府鎖魂", "heroes": ["h_yanluo", "h_wuchang"], "desc": "持續傷害 +40%、速度 +10%（閻羅判生死、無常拘魂）", "fx": {"dotMult": 0.40, "spd_pct": 0.10}},
    {"id": "p_mowang", "name": "上古魔尊", "heroes": ["h_xingtian", "h_daji"], "desc": "全隊攻擊 +12%、吸血 +6%（刑天狂戰＋九尾魅焰）", "fx": {"atk_pct": 0.12, "lifesteal": 0.06}},
    {"id": "p_jiansheng", "name": "萬劍歸流", "heroes": ["h_tongtian", "h_susanoo"], "desc": "暴擊率 +12%、暴傷 +25%（東西雙劍聖無雙連斬）", "fx": {"crit": 0.12, "crit_dmg": 0.25}},
    {"id": "p_yangguang", "name": "鳳耀日輪", "heroes": ["h_amaterasu", "h_yaochi"], "desc": "治療量 +25%、攻擊 +10%（太陽女神與鳳凰仙子）", "fx": {"healMult": 0.25, "atk_pct": 0.10}},
    {"id": "p_fengshen", "name": "封神演義", "heroes": ["h_nezha", "h_daji"], "desc": "持續傷害 +40%、暴擊 +10%（紅蓮真火與傾城狐火）", "fx": {"dotMult": 0.40, "crit": 0.10}},
]


def run() -> None:
    heroes = json.loads((DATA / "heroes.json").read_text(encoding="utf-8"))
    skills = json.loads((DATA / "skills.json").read_text(encoding="utf-8"))
    world = json.loads((DATA / "world.json").read_text(encoding="utf-8"))
    syn = json.loads((DATA / "synergy.json").read_text(encoding="utf-8"))

    # Keep only base 16 if re-running idempotently
    heroes = [h for h in heroes if h["id"] in ORIG_UPGRADES]
    orig_skill_ids = {s["id"] for s in skills if s["hero"] in ORIG_UPGRADES and s["kind"] != "ultimate"}
    skills = [s for s in skills if s["id"] in orig_skill_ids]

    # 1. Upgrade original 16 heroes with pantheon, quote, and personal ultimate
    for h in heroes:
        pantheon, quote, uid, uname, udesc, ueff = ORIG_UPGRADES[h["id"]]
        h["pantheon"] = pantheon
        h["quote"] = quote
        h["ultimate"] = uid
        skills.append({
            "id": uid, "hero": h["id"], "kind": "ultimate", "name": uname, "desc": udesc,
            "effects": ueff, "icon": h["active"],
        })

    # 2. Append 20 new Cross-Mythology heroes + 60 new skills (active, ultimate, passive)
    for nh in NEW_HEROES:
        heroes.append({
            "id": nh["id"], "name": nh["name"], "title": nh["title"], "pantheon": nh["pantheon"],
            "faction": nh["faction"], "role": nh["role"], "rarity": nh["rarity"],
            "quote": nh["quote"], "basic": nh["basic"], "active": nh["active"],
            "ultimate": nh["ultimate"], "passive": nh["passive"],
            "lore": nh["lore"], "art": nh["art"], "basicIcon": nh["basicIcon"],
        })
        aname, acd, adesc, aeff = nh["active_def"]
        uname, udesc, ueff = nh["ult_def"]
        pname, pdesc, pmods = nh["passive_def"]
        skills.append({"id": nh["active"], "hero": nh["id"], "kind": "active", "name": aname, "cd": acd, "desc": adesc, "effects": aeff, "icon": nh["active"]})
        skills.append({"id": nh["ultimate"], "hero": nh["id"], "kind": "ultimate", "name": uname, "desc": udesc, "effects": ueff, "icon": nh["active"]})
        skills.append({"id": nh["passive"], "hero": nh["id"], "kind": "passive", "name": pname, "desc": pdesc, "mods": pmods, "icon": nh["passive"]})

    # 3. Expand enemies & chapters in world.json idempotently
    orig_enemy_ids = {e["id"] for e in world["enemies"] if e["id"] not in {x["id"] for x in NEW_ENEMIES}}
    world["enemies"] = [e for e in world["enemies"] if e["id"] in orig_enemy_ids] + NEW_ENEMIES
    orig_ch_ids = {c["id"] for c in world["chapters"] if c["id"] not in {x["id"] for x in NEW_CHAPTERS}}
    world["chapters"] = [c for c in world["chapters"] if c["id"] in orig_ch_ids] + NEW_CHAPTERS

    # 4. Expand synergy.json (add Yao faction resonance + 16 new cross-mythology pairs = 24 total)
    syn["factions"]["yao"] = {
        "name": "神魔霸世",
        "tiers": [
            {"n": 2, "desc": "全隊傷害 +8%、吸血 +5%", "fx": {"dmg_pct": 0.08, "lifesteal": 0.05}},
            {"n": 3, "desc": "全隊傷害 +14%、暴傷 +25%、吸血 +8%", "fx": {"dmg_pct": 0.14, "crit_dmg": 0.25, "lifesteal": 0.08}},
            {"n": 4, "desc": "全隊傷害 +20%、暴傷 +40%、吸血 +12%、生命 +10%", "fx": {"dmg_pct": 0.20, "crit_dmg": 0.40, "lifesteal": 0.12, "hp_pct": 0.10}},
        ],
    }
    orig_pair_ids = {p["id"] for p in syn["pairs"] if p["id"] not in {x["id"] for x in NEW_PAIRS}}
    syn["pairs"] = [p for p in syn["pairs"] if p["id"] in orig_pair_ids] + NEW_PAIRS

    (DATA / "heroes.json").write_text(json.dumps(heroes, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    (DATA / "skills.json").write_text(json.dumps(skills, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (DATA / "world.json").write_text(json.dumps(world, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    (DATA / "synergy.json").write_text(json.dumps(syn, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Expanded: {len(heroes)} heroes, {len(skills)} skills, {len(world['enemies'])} enemies, {len(world['chapters'])} chapters, {len(syn['pairs'])} pairs")


if __name__ == "__main__":
    run()
