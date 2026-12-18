// Thought-of-the-day seed: a fixed list for children (and the grown-ups
// reading along). Themes: effort over talent, mistakes as learning, kindness, honesty, curiosity, patience,
// gratitude, courage, healthy habits (sleep, movement, water, outdoors, screens off). No shame, no comparison,
// no diet talk. Original texts written for this project (no third-party quotes).
// The list is copied ONCE into a Home Assistant To-do list (the thought-of-the-day list, in the family language) when Family
// Hub creates that list; from then on the HA list is the source (edit / add / tick to skip in the HA app).
export interface Quote {
  ro: string;
  en: string;
}

export const QUOTES: readonly Quote[] = [
  { ro: 'Greșelile sunt felul în care creierul tău învață lucruri noi.', en: 'Mistakes are how your brain learns new things.' },
  { ro: 'Încă nu știi? Încă. Cuvântul acesta schimbă tot.', en: "You can't do it yet? Yet. That word changes everything." },
  { ro: 'Un cuvânt bun spus azi poate face cuiva toată ziua frumoasă.', en: "One kind word today can make someone's whole day better." },
  { ro: 'Curajul nu înseamnă să nu-ți fie frică. Înseamnă să încerci oricum.', en: "Courage isn't having no fear. It's trying anyway." },
  { ro: 'Fiecare zi e o pagină nouă. Tu alegi ce scrii pe ea.', en: 'Every day is a new page. You choose what to write on it.' },
  { ro: 'Întrebările sunt ușile prin care intră lucrurile noi.', en: 'Questions are the doors new things come through.' },
  { ro: 'Puțin în fiecare zi face mult într-un an.', en: 'A little every day becomes a lot in a year.' },
  { ro: 'Adevărul spus cu blândețe e un dar.', en: 'The truth, said gently, is a gift.' },
  { ro: 'Corpul tău iubește mișcarea. Aleargă, sari, dansează!', en: 'Your body loves to move. Run, jump, dance!' },
  { ro: 'Un somn bun e superputerea ascunsă a campionilor.', en: 'Good sleep is the secret superpower of champions.' },
  { ro: 'Când împarți bucuria, ea se face mai mare.', en: 'When you share joy, it grows bigger.' },
  { ro: 'Nu trebuie să fii cel mai bun. Trebuie doar să fii mai bun decât ieri.', en: "You don't have to be the best. Just a bit better than yesterday." },
  { ro: 'Răbdarea e să aștepți zâmbind.', en: 'Patience is waiting with a smile.' },
  { ro: 'Mulțumesc e un cuvânt mic cu putere mare.', en: 'Thank you is a small word with big power.' },
  { ro: 'Ce e greu azi va fi ușor mâine, dacă exersezi.', en: "What's hard today gets easy tomorrow, if you practise." },
  { ro: 'Ascultă cu atenție: fiecare om are o poveste.', en: 'Listen closely: everyone has a story.' },
  { ro: 'Aerul de afară e cel mai bun loc de joacă.', en: 'Fresh air makes the best playground.' },
  { ro: 'E în regulă să ceri ajutor. Așa fac și cei mai curajoși.', en: "It's okay to ask for help. The bravest people do." },
  { ro: 'Emoțiile tale sunt importante. Spune-le cu cuvinte.', en: 'Your feelings matter. Put them into words.' },
  { ro: 'O carte bună e o călătorie fără bilet.', en: 'A good book is a trip without a ticket.' },
  { ro: 'Apa e prietena ta. Un pahar acum?', en: 'Water is your friend. A glass right now?' },
  { ro: 'Încearcă ceva nou azi, chiar și ceva mic.', en: 'Try something new today, even something small.' },
  { ro: 'Ordinea în cameră face loc pentru idei noi.', en: 'A tidy room makes space for new ideas.' },
  { ro: 'Să ajuți acasă înseamnă să fii parte din echipă.', en: 'Helping at home means being part of the team.' },
  { ro: 'Diferențele dintre noi fac lumea mai interesantă.', en: 'Our differences make the world more interesting.' },
  { ro: 'Când te enervezi, respiră adânc de trei ori. Apoi vorbește.', en: "When you're upset, take three deep breaths. Then talk." },
  { ro: 'Să-ți ceri iertare e un semn de putere.', en: 'Saying sorry is a sign of strength.' },
  { ro: 'Ești mai capabil decât crezi.', en: 'You can do more than you think.' },
  { ro: 'Ecranele așteaptă. Joaca de afară nu.', en: "Screens can wait. Outdoor play can't." },
  { ro: 'Fructele și legumele colorate îți dau energie pentru joacă.', en: 'Colourful fruit and vegetables give you energy to play.' },
  { ro: 'Un prieten bun e și cel care te ascultă.', en: 'A good friend is one who listens.' },
  { ro: 'Pașii mici te duc tot până sus pe munte.', en: 'Small steps still get you to the top of the mountain.' },
  { ro: 'Să te bucuri de ce ai e o comoară.', en: 'Enjoying what you have is a treasure.' },
  { ro: 'Imaginația ta poate construi orice.', en: 'Your imagination can build anything.' },
  { ro: 'Respectul se dă și se primește.', en: 'Respect is given and received.' },
  { ro: 'Dacă cazi, te ridici și înveți cum să nu mai cazi.', en: 'If you fall, you get up and learn how not to fall again.' },
  { ro: 'Natura are nevoie de grija noastră. Și tu poți ajuta.', en: 'Nature needs our care. You can help too.' },
  { ro: 'Un zâmbet e ceva ce poți da oricui, oricând.', en: 'A smile is something you can give anyone, anytime.' },
  { ro: 'Să termini ce ai început te face mândru de tine.', en: 'Finishing what you start makes you proud of yourself.' },
  { ro: 'E bine să fii tu însuți. Nimeni altcineva nu poate.', en: "It's good to be yourself. Nobody else can be." },
  { ro: 'Cine învață să aștepte rândul se joacă mai frumos.', en: 'Taking turns makes every game more fun.' },
  { ro: 'Mintea odihnită învață mai repede.', en: 'A rested mind learns faster.' },
  { ro: 'Sportul te învață să pierzi frumos și să câștigi frumos.', en: 'Sport teaches you to lose well and win well.' },
  { ro: 'Fiecare zi bună începe cu un mic dejun și o îmbrățișare.', en: 'Every good day starts with breakfast and a hug.' },
  { ro: 'Să spui ce gândești, cu respect, e curaj.', en: 'Saying what you think, with respect, is courage.' },
  { ro: 'Lucrurile frumoase se fac cu răbdare.', en: 'Beautiful things are made with patience.' },
  { ro: 'Cine e blând cu animalele are inimă mare.', en: 'Being gentle with animals shows a big heart.' },
  { ro: 'Ziua de azi nu se mai repetă. Fă-o să conteze.', en: "Today won't come again. Make it count." },
  { ro: 'Când un lucru nu iese, încearcă altfel.', en: "When something doesn't work, try another way." },
  { ro: 'Muzica, desenul și joaca sunt hrană pentru suflet.', en: 'Music, drawing and play are food for the soul.' },
  { ro: 'Nu compara începutul tău cu mijlocul altcuiva.', en: "Don't compare your beginning with someone else's middle." },
  { ro: 'Ești iubit așa cum ești.', en: 'You are loved just as you are.' },
  { ro: 'O plimbare în familie e o aventură mică.', en: 'A family walk is a small adventure.' },
  { ro: 'Spălatul pe mâini e un gest mic care te ține sănătos.', en: 'Washing your hands is a small habit that keeps you healthy.' },
  { ro: 'Cine învață ceva nou în fiecare zi nu se plictisește niciodată.', en: 'Learn something new every day and you will never be bored.' },
  { ro: 'Promisiunile mici ținute fac încrederea mare.', en: 'Small promises kept build big trust.' },
  { ro: 'Poți fi un erou și ajutând pe cineva să lege un șiret.', en: 'You can be a hero just by helping someone tie a shoelace.' },
  { ro: 'Seara, gândește-te la un lucru bun care ți s-a întâmplat azi.', en: 'At night, think of one good thing that happened today.' },
  { ro: 'Efortul tău contează mai mult decât nota.', en: 'Your effort matters more than the grade.' },
  { ro: 'Fiecare „nu pot” poate deveni „am reușit”.', en: 'Every "I can\'t" can become "I did it".' },
];

/**
 * Index of the thought of the day among `n` items for a day key (YYYY-MM-DD in the family time zone). Steps
 * with a stride coprime to `n`, so every item comes once per cycle and neighbours differ in theme.
 */
export function quoteIndex(dayKey: string, n: number): number {
  if (n <= 0) return -1;
  const day = Math.floor(Date.parse(`${dayKey}T00:00:00Z`) / 86_400_000);
  const stride = n % 37 === 0 ? 1 : 37; // 37 is prime
  return (((day * stride) % n) + n) % n;
}
