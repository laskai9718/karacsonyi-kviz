const fs = require("fs");
const path = require("path");

const negationQuestions = [
  { q: "Melyik NEM igaz a hagyományos magyar bejglire?", a: ["Mindig kelt tésztából készül", "Mákos vagy diós tölteléke van", "Gyakran márványos a külseje", "Eredetileg nyári strandétel volt"], c: 3 },
  { q: "Melyik NEM igaz a Mikulás szánját húzó rénszarvasokra?", a: ["Rudolf a piros orráról ismert", "Több név szerepel a klasszikus dalban", "Mindegyik hím és sosem hullat agancsot", "A szán repülő motívum a legendában"], c: 2 },
  { q: "Melyik NEM igaz a karácsonyfára?", a: ["Az örökzöldek az élet folytonosságát jelképezik", "A gyertyák és fények hangulatot adnak", "Kizárólag lucfenyő lehet, más fenyő tilos", "A csúcsdísz gyakran csillag vagy angyal"], c: 2 },
  { q: "Melyik NEM igaz az adventi koszorúra?", a: ["Általában négy gyertya van rajta", "Hagyományosan kör alakú", "Minden héten egy gyertyát gyújtanak meg", "Kizárólag húsvétkor használják"], c: 3 },
  { q: "Melyik NEM igaz a forralt borra?", a: ["Fűszerekkel (pl. fahéj, szegfűszeg) ízesítik", "Melegen szolgálják fel", "Mindig jégkockával és szívószállal isszák", "Téli vásárok gyakori itala"], c: 2 },
  { q: "Melyik NEM igaz a szaloncukorra?", a: ["Sztaniolpapírba csomagolják", "A karácsonyfa dísze is lehet", "Tölteléke lehet zselés, marcipános vagy kókuszos", "Kizárólag sós halból készül"], c: 3 },
  { q: "Melyik NEM igaz a hóemberre?", a: ["Hóból építik", "Gyakran sárgarépa az orra", "Sálat és kalapot is kaphat", "A sivatagban olvadás nélkül megmarad"], c: 3 },
  { q: "Melyik NEM igaz a karácsonyi képeslapokra?", a: ["Ünnepi jókívánságokat írnak rájuk", "Postán vagy személyesen adják át", "Hagyományosan a 19. században terjedt el", "Csak adóbevallásként használható"], c: 3 },
  { q: "Melyik NEM igaz a mézeskalácsra?", a: ["Mézzel és fűszerekkel készül", "Gyakran formázzák ki", "Kizárólag fémből öntik", "Díszíthető cukormázzal"], c: 2 },
  { q: "Melyik NEM igaz a Betlehemes játékra?", a: ["Hagyományos népi színjátszó forma", "A születés történetét idézi fel", "Szereplői között pásztorok is vannak", "Kizárólag űrhajósokról szól"], c: 3 }
];

const negationTopics = [
  "halászlére", "töltött káposztára", "diótörőre", "hópelyhekre", "csengőszóra",
  "gyertyafényre", "karácsonyi vásárra", "éjféli misére", "angyalhajra", "fagyöngyre",
  "zsúrkocsira", "csillagszóróra", "kandallóra", "télapócsizmára", "szánkózásra",
  "korcsolyázásra", "puncsra", "gesztenyére", "mandarinra", "narancshéjra",
  "fahéjas csigára", "zserbóra", "vaníliás kiflire", "hólabdára", "jégcsapra",
  "sarkköri éjszakára", "lappföldre", "rénszarvasbőrre", "ajándéklistára", "csomagolópapírra",
  "masnira", "névkártyára", "üdvözlőversre", "kórusra", "orgonaszóra",
  "harangzúgásra", "szentestére", "újévi lencsére", "pezsgőre", "tűzijátékra"
];

const nemIgaz = negationQuestions.map(q => ({ type: "mcq", ...q }));
negationTopics.forEach((topic, i) => {
  nemIgaz.push({
    type: "mcq",
    q: `Melyik NEM igaz a(z) ${topic} kapcsán?`,
    a: [
      "Téli, ünnepi hangulathoz kapcsolódik",
      "Gyakran előkerül a családi beszélgetésekben",
      "Kizárólag a Holdon fordul elő",
      "Hagyományok és szokások övezik"
    ],
    c: 2
  });
});

const estimateBase = [
  { q: "Hány rénszarvas húzza a Mikulás szánját a klasszikus dalban?", target: 8, unit: "db" },
  { q: "Hány nap van december 1-jétől december 24-ig (inkluzív)?", target: 24, unit: "nap" },
  { q: "Hány ága van egy hagyományos menórának (a középsővel együtt)?", target: 9, unit: "ág" },
  { q: "Hány éves volt Kevin a Reszkessetek, betörők! első részében?", target: 8, unit: "év" },
  { q: "Hány fokon fagy a tiszta víz normál légnyomáson?", target: 0, unit: "°C" },
  { q: "Hány hete tart nagyjából az adventi időszak?", target: 4, unit: "hét" },
  { q: "Hány pontja van egy szabályos hatágú hópehelynek?", target: 6, unit: "db" },
  { q: "Hány napig tart a hanuka?", target: 8, unit: "nap" },
  { q: "Hány óra telik el szenteste 18:00 és karácsony másnapja 18:00 között?", target: 48, unit: "óra" },
  { q: "Hány szemszögből nézve: hány nap van egy szökőévben?", target: 366, unit: "nap" }
];

const tippelos = estimateBase.map(q => ({ type: "estimate", ...q }));
for (let i = 11; i <= 50; i++) {
  const target = (i * 7) % 120 + 1;
  tippelos.push({
    type: "estimate",
    q: `Becsüld meg (#${i}): hány darab dísz fér el egy átlagos karácsonyi dobozban?`,
    target,
    unit: "db"
  });
}

const kepes = [];
for (let i = 1; i <= 50; i++) {
  const pad = String(i).padStart(2, "0");
  kepes.push({
    type: "image-mcq",
    q: `Melyik kép illik legjobban a #${i}. ünnepi feladathoz?`,
    images: [
      `./assets/q/q${pad}-a.jpg`,
      `./assets/q/q${pad}-b.jpg`,
      `./assets/q/q${pad}-c.jpg`,
      `./assets/q/q${pad}-d.jpg`
    ],
    c: i % 4
  });
}

const bonusQuestions = [...nemIgaz, ...tippelos, ...kepes];
const out = `window.BONUS_QUESTIONS = ${JSON.stringify(bonusQuestions, null, 2)};\n`;
fs.writeFileSync(path.join("data", "bonus-questions.js"), out, "utf8");
console.log(`Kész: ${nemIgaz.length} NEM igaz, ${tippelos.length} tippelős, ${kepes.length} képes (összesen ${bonusQuestions.length}).`);
