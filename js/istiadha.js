// Reciters whose own recording on mp3quran.net begins with the isti'adha, and the surah whose recording was checked.
// Only names and surah numbers are kept here; the sound and its timings always come from the source.
// Checked by speech recognition on 2026-12-27. Reciters not listed start without it: their recordings do not have it,
// have other speech before it, or could not be confirmed.
const list = (surah, codes) => codes.trim().split(/\s+/).map(code => [code, surah]);
export const ISTIADHA = Object.fromEntries([
  ...list(1, `
    abdulaziz-ahmad/r1 abdulaziz-zahrani/r1 abdulbari-muhammad/r1 abdulbari-thubaiti/r1 abdulbasit-abdulsamad/r1
    abdulbasit-abdulsamad/r3 abdullah-abdal/r1 abdullah-basfar/r1 abdullah-buaijan/r1 abdullah-ghailan/r1
    abdullah-juhani/r1 abdullah-kamel/r1 abdullah-kandari/r1 abdullah-khalaf/r1 abdullah-khayyat/r1
    abdullah-matrood/r1 abdullah-mousa/r1 abdulmohsen-harthi/r1 abdulmohsen-qasim/r1 abdulrahman-majed/r1
    abdulrahman-oosi/r1 abdulrahman-sudais/r1 abdulrasheed-sufi/r3 abubakr-shatri/r1 adel-kalbani/r1 adel-rayyan/r1
    ahmad-ajmi/r1 ahmad-amer/r1 ahmad-hawashi/r1 ahmad-masarawi/r1 ahmad-naina/r1 ahmad-saber/r1 ahmad-shaheen/r1
    ahmad-suwailem/r1 ahmad-tarabulsi/r2 akram-alaqmi/r1 ali-hudhaifi/r1 ali-souissi/r1 alijon-hamdan/r1
    asim-luhaidan/r1 ayman-rushdi-swaid/r1 dawood-hamza/r1 haitham-dukhain/r1 hassan-daghriri/r1 hassan-saleh/r1
    hatem-waer/r1 ibrahim-akhdar/r1 ibrahim-asiri/r1 ibrahim-dosari/r2 ibrahim-jormy/r1 jamaan-osaimi/r1
    jamal-abdullah/r1 junaid-abdullah/r1 khalid-abdulkafi/r1 khalid-jalil/r1 khalid-mohammadi/r1 khalid-mohanna/r1
    khalid-ziyadi/r1 khalifa-tunaiji/r1 maher-muaiqly/r3 mahmoud-abdulhakam/r1 mahmoud-husary/r1 mahmoud-husary/r2
    mahmoud-husary/r6 mahmoud-rifai/r1 mishary-alafasy/r1 moeedh-harthi/r1 muhammad-abdulkareem/r1 muhammad-ayyub/r1
    muhammad-ayyub/r2 muhammad-bukhait/r1 muhammad-burhaji/r1 muhammad-jibreel/r1 muhammad-khan/r1
    muhammad-luhaidan/r1 muhammad-minshawi/r1 muhammad-minshawi/r2 muhammad-muhaisni/r1 muhammad-shah/r1
    muhammad-shareef/r1 muhammad-tablawi/r1 muhammad-zubaidi/r1 mukhtar-haj/r1 mustafa-azzawi/r1 nadhir-maliki/r1
    nasser-asfour/r1 nasser-majed/r1 neama-hassan/r1 raad-kurdi/r1 rami-duais/r1 saad-ghamdi/r1 saber-abdulhakam/r1
    saber-abdulhakam/r2 saber-abdulhakam/r5 saber-abdulhakam/r6 sahl-yassin/r1 salah-budair/r1 salah-bukhatir/r1
    salah-hashim/r1 saleh-quraishi/r1 saleh-sahood/r1 saud-shuraim/r1 sayed-hashemi/r1 sayed-ramadan/r1
    shirzad-taher/r1 tawfeeq-sayegh/r1 yahya-hawwa/r1 yasser-qurashi/r1 yousef-ahmad/r1 yousef-shoaey/r1 zain-ahmad/r1
    zaki-daghistani/r1
  `),
  ...list(9, `
    abdulaziz-turki/r1 abdulbadi-ghailan/r1 abdulelah-aoun/r1 abdulhadi-kanakeri/r1 abdulwadood-haneef/r1
    badr-turki/r1 bandar-baleela/r1 faisal-hajri/r1 ibrahim-shahri/r1 idrees-abkar/r1 khalid-qahtani/r1
    maher-muaiqly/r1 majed-zamil/r1 mansour-salimi/r1 musa-bilal/r1 nabil-rifai/r1 nasser-qatami/r1 omar-duraiwiz/r1
    saleh-habdan/r1 yasser-dosari/r1 yousef-aidarous/r1
  `),
]);
