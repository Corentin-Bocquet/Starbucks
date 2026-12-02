/* EVER : Configuration du Codex : assistant 3 étapes, palettes, héros. */
/* Assistant de choix : 3 étapes par onglet, 2 à 6 options par étape.
   La norme des "product finders" du web est 3 à 5 étapes ; on reste à 3 pour ne pas lasser. */
const ANY = {v:null, n:'Peu importe', s:'Montre-moi tout', img:'ck-bar-non'};

const WIZ = {
 sb:[
  {key:'temp2', q:'Tu le veux comment ?', sub:'La température, c\'est le premier tri.', opts:[
   {v:'chaud', n:'Chaud', s:'Tasse fumante', img:'sb-temp-chaud'},
   {v:'glace', n:'Glacé', s:'Sur glaçons', img:'sb-temp-glace'},
   {v:'mixe', n:'Mixé', s:'Frappuccino', img:'sb-temp-mixe'}, ANY]},
  {key:'base', q:'Sur quelle base ?', sub:'Ce qui donne le goût dominant.', opts:[
   {v:'cafe', n:'Café', s:'Espresso ou filtre', img:'sb-base-cafe'},
   {v:'lait', n:'Sans café', s:'Lait et chocolat', img:'sb-base-lait'},
   {v:'the', n:'Thé & matcha', s:'Chai, matcha, Earl Grey', img:'sb-base-the'},
   {v:'fruit', n:'Fruité', s:'Refreshers', img:'sb-base-fruit'}, ANY]},
  {key:'gour', q:'Léger ou gourmand ?', sub:'Compté sur une taille Grande.', opts:[
   {v:'leger', n:'Léger', s:'Moins de 150 kcal', img:'sb-gour-leger'},
   {v:'equilibre', n:'Équilibré', s:'150 à 300 kcal', img:'sb-gour-equilibre'},
   {v:'gourmand', n:'Gourmand', s:'Plus de 300 kcal', img:'sb-gour-gourmand'}, ANY]}],
 ck:[
  {key:'alcool', q:'Tu pars sur quel alcool ?', sub:'Un seul choix, on affine juste après.', opts:[
   {v:'rhum', n:'Rhum', s:'Blanc, ambré, overproof', img:'ck-alcool-rhum'},
   {v:'whisky', n:'Whisky', s:'Bourbon, rye, blend', img:'ck-alcool-whisky'},
   {v:'vodka', n:'Vodka', s:'Neutre et polyvalente', img:'ck-alcool-vodka'},
   {v:'tequila', n:'Tequila', s:'Agave et agrumes', img:'ck-alcool-tequila'},
   {v:'gin', n:'Gin', s:'Genièvre et botaniques', img:'ck-alcool-gin'},
   {v:'autre', n:'Autres', s:'Cognac, cachaça, bulles', img:'ck-alcool-autre'}, ANY]},
  {key:'humeur', q:'Envie de quoi, là ?', sub:'Le profil de goût, pas la recette.', opts:[
   {v:'frais', n:'Frais & acidulé', s:'Citron, menthe, bulles', img:'ck-humeur-frais'},
   {v:'tropical', n:'Tropical', s:'Ananas, passion, mangue', img:'ck-humeur-tropical'},
   {v:'corse', n:'Corsé & amer', s:'Court, alcool en avant', img:'ck-humeur-corse'},
   {v:'gourmand', n:'Crémeux', s:'Coco, crème, dessert', img:'ck-humeur-gourmand'},
   {v:'chic', n:'Chic & festif', s:'Verre à pied, élégant', img:'ck-humeur-chic'}, ANY]}],
 mm:[
  {key:'moment', q:'C\'est pour quel moment ?', sub:'Le service décide de tout le reste.', opts:[
   {v:'apero', n:'Apéro', s:'À grignoter', img:'mm-moment-apero'},
   {v:'entree', n:'Entrée', s:'Salades et petits plats', img:'mm-moment-entree'},
   {v:'plat', n:'Plat', s:'Le vrai repas', img:'mm-moment-plat'},
   {v:'dessert', n:'Dessert', s:'La fin qu\'on retient', img:'mm-moment-dessert'}, ANY]},
  {key:'serv', q:'Chaud ou froid ?', sub:'Comment ça se sert à table.', opts:[
   {v:'chaud', n:'Chaud', s:'Sortie de casserole', img:'mm-serv-chaud'},
   {v:'froid', n:'Froid', s:'Frigo ou ambiante', img:'mm-serv-froid'}, ANY]},
  {key:'mode', q:'Tu allumes le four ?', sub:'Utile quand on a la flemme.', opts:[
   {v:'four', n:'Au four', s:'Gratins et gâteaux', img:'mm-mode-four'},
   {v:'sansfour', n:'Sans four', s:'Poêle, casserole, cru', img:'mm-mode-sansfour'}, ANY]}]
};

/* Palettes de fond des cartes, une teinte par index, dérivées de la DA de l'onglet */
const CARDCOL = {
 sb:[['#D6EDE3','#00643C'],['#E7F0D9','#4E7A2E'],['#FBE9D2','#B0703A'],['#E3E9F5','#3D5A8A'],['#F5DEE4','#9A3F5C'],['#E8E2F2','#5B3E8E']],
 ck:[['#F3DCE7','#7B2D56'],['#FADFD3','#B05A34'],['#E5DDF0','#4E3475'],['#F7E6C9','#96702A'],['#DCE9E4','#2F6B54'],['#EDE1DB','#7A5B4C']],
 mm:[['#F6E2CE','#A8542A'],['#EAE6D4','#6E6A38'],['#F7DDD8','#9C4436'],['#E2EAD9','#4C6B3C'],['#EDE3F0','#6B4478'],['#DCE7EC','#3E6274']]
};


const MMCATS=[{id:'mamie-sucre',nom:'Le sucré',ico:'🍰',desc:'Desserts, goûters et douceurs de fin de repas.'},
              {id:'mamie-sale',nom:'Le salé',ico:'🍲',desc:'Entrées, plats et apéros de la maison.'}];
const CATOBJ={};[...CATS,...CKCATS,...MMCATS].forEach(c=>CATOBJ[c.id]=c);
const CATNAME={};Object.keys(CATOBJ).forEach(k=>CATNAME[k]=CATOBJ[k].nom);
const BADGE={permanent:'',saison:'Saisonnier',archive:'Archive',secret:'Secret',base:'Base maison',rare:'Rare en France'};
const BCLS={saison:'sai',archive:'arc',secret:'sec',base:'bas',rare:'arc'};
const SIZENAME={t:'Tall · 355 ml',g:'Grande · 473 ml',v:'Venti · 591 ml'};
const STOCKDEF={sb:PLACARD,ck:BAR,mm:GARDE};
/* Noms du stock par onglet : une même clé (lait, sucre, espresso,
   chocolat, epices) n'a pas le même sens au Café, au Bar et en
   cuisine. On lit donc toujours STOCKNAME[onglet][clé]. */
const STOCKNAME={sb:{},ck:{},mm:{}};Object.keys(STOCKDEF).forEach(t=>STOCKDEF[t].forEach(b=>STOCKNAME[t][b.k]=b.n));

/* Ce qu'une recette demande au placard ou au garde-manger, déduit
   de ses ingrédients. Sert aux créations de l'IA (leurs ingrédients
   n'ont pas de clé) et au contrôle tools/verif-bar.js, qui compare
   ces règles aux listes sk saisies à la main.
   Le sel, l'eau et l'huile ne comptent pas : tout le monde en a.
   Un ingrédient facultatif ou optionnel ne compte pas non plus. */
const SKREGLES={
 sb:[
  ['espresso',/espresso|ristretto/],
  ['filtre',/cafe filtre|cold brew|cafe moulu/],
  ['lait',/(^| )lait( |$)(?!(de coco|d amande|d avoine))|^mousse|^base creme/],
  ['vegetal',/lait (de coco|d amande|d avoine)/],
  ['creme',/creme (liquide|fouettee)|sweet cream|cold foam/],
  ['matcha',/matcha/],
  ['chai',/chai/],
  ['the',/(^| )the( |$)|earl grey|english breakfast|infusion|tango tea/],
  ['caramel',/caramel/],
  ['chocolat',/mocha|chocolat/],
  ['vanille',/sirop de vanille|vanilla/],
  ['fruits',/^base (?!creme|sucree)|jus de|puree|lyophilis|fruit du dragon|kiwi|limonade/]],
 mm:[
  ['oeufs',/(^| )oeufs?( |$)/],
  ['beurre',/beurre|margarine/],
  ['farine',/farine/],
  ['lait',/(^| )lait( |$)|creme (fraiche|liquide|entiere)/,/chocolat|coco/],
  ['fromage',/fromage|gruyere|emmental|mascarpone|parmesan|comte|mozzarella|cheddar|chevre|feta|ricotta/],
  ['chocolat',/chocolat|cacao|nesquik/],
  ['sucre',/sucre|cassonade|(^| )miel( |$)/,/non sucre|sans sucre/],
  ['viande',/viande|boeuf|veau|porc|dinde|poulet|jambon|lardon|couenne|saucisse|agneau|canard/,/bouillon|fond de/],
  ['legumes',/legume|courgette|carotte|oignon|tomate|salade|betterave|asperge|champignon|pommes? de terre|poireau|(^| )mais( |$)|(^| )ail( |$)|echalote|poivron|aubergine|epinard|haricot|petits pois|(^| )chou/,/moulu|poudre|deshydrate|seche/],
  ['alcool',/(^| )vin( |$)|rhum|cognac|marsala|madere|biere|pastis|(^| )anis|ouzo|raki|whisky|calvados|kirsch|liqueur|porto|armagnac|cidre/,/vinaigre/],
  ['cafe',/cafe|expresso|espresso/,/c a cafe|cuillere/],
  ['epices',/poivre|persil|estragon|origan|chili|sauge|basilic|marjolaine|paprika|vanille|bouquet garni|epice|cannelle|muscade|thym|laurier|herbes|curry|cumin|gingembre/,/sucre/]]
};
function skDepuis(tab, ing){
  const R=SKREGLES[tab]; if(!R) return [];
  const nrm=(s)=>String(s||'').toLowerCase().replace(/œ/g,'oe').replace(/æ/g,'ae')
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const out=new Set();
  (ing||[]).forEach((i)=>{
    if(!i||i.opt||/facultatif|optionnel/i.test(i.n||'')) return;
    /* « Gâteau · Œufs » : seule la partie après le point compte. */
    const parts=String(i.n||'').split('·');
    const n=nrm(parts[parts.length-1].replace(/\(.*?\)/g,''));
    R.forEach(([k,oui,non])=>{ if(oui.test(n)&&!(non&&non.test(n))) out.add(k); });
  });
  return Array.from(out).sort();
}
const STOCKTITLE={sb:'Mon placard',ck:'Mon bar',mm:'Mon garde-manger'};
const DATA={sb:()=>DRINKS,ck:()=>COCKTAILS,mm:()=>MAMIE};
const CATLIST={sb:()=>CATS,ck:()=>CKCATS,mm:()=>MMCATS};
const HERO={
 sb:{img:IMG.hero, kicker:'Café', eye:"103 boissons à refaire chez toi", t:'Café', em:'',
     p:"Toute la carte, en millilitres, avec l'ordre à suivre et les réglages de la machine.",
     stats:[[DRINKS.length,'recettes'],[CATS.length,'catégories'],[3,'tailles']]},
 ck:{img:IMG['hero-ck'], kicker:'Bar', eye:COCKTAILS.length+' cocktails, du classique au maison', t:'Bar', em:'',
     p:"Les grands classiques, les pétillants et les digestifs. Coche ce que tu as, l'app te dit ce que tu peux faire ce soir.",
     stats:[[COCKTAILS.length,'cocktails'],[BAR.length,'ingrédients'],[CKCATS.length,'familles']]},
 mm:{img:IMG['hero-mm'], kicker:'Recettes', eye:MAMIE.length+' recettes de famille', t:'Recettes', em:'',
     p:"Celles qu'on se raconte et qu'on finit par oublier. Les quantités exactes et les photos d'origine.",
     stats:[[MAMIE.length,'recettes'],[MAMIE.filter(r=>r.cat==='mamie-sucre').length,'sucrées'],[MAMIE.filter(r=>r.cat==='mamie-sale').length,'salées']]}
};

/* ============================================================
   Il te manque… remplace par

   Les substitutions courantes, sans IA : pour chaque ingrédient
   du stock (Bar, cuisine, placard), une ou deux solutions de
   remplacement. La clé `k` désigne l'ingrédient de remplacement
   quand il est lui-même dans le stock : la fiche dit alors « tu en
   as ». Sinon, seul le texte s'affiche.
   Repères de bar et de cuisine courants, pas une règle absolue :
   le goût change un peu, le geste reste le même.
   ============================================================ */
const SUBSTITUTS = {
 ck: {
  'gin': [{ k: 'vodka', t: 'Vodka, avec un zeste de citron' }],
  'vodka': [{ k: 'gin', t: 'Gin, plus aromatique' }, { k: 'rhum-blanc', t: 'Rhum blanc' }],
  'rhum-blanc': [{ k: 'rhum-ambre', t: 'Rhum ambré, plus rond' }, { k: 'cachaca', t: 'Cachaça' }],
  'rhum-ambre': [{ k: 'rhum-blanc', t: 'Rhum blanc avec un trait de sirop de canne' }],
  'rhum-overproof': [{ k: 'rhum-ambre', t: 'Rhum ambré, un peu plus de dose' }],
  'tequila': [{ k: 'mezcal', t: 'Mezcal, plus fumé' }],
  'mezcal': [{ k: 'tequila', t: 'Tequila' }],
  'bourbon': [{ k: 'rye', t: 'Whisky de seigle, plus sec' }, { k: 'whisky', t: 'Whisky blend' }],
  'rye': [{ k: 'bourbon', t: 'Bourbon, plus doux' }],
  'whisky': [{ k: 'bourbon', t: 'Bourbon' }],
  'cognac': [{ k: 'bourbon', t: 'Bourbon ou un brandy' }],
  'cachaca': [{ k: 'rhum-blanc', t: 'Rhum blanc agricole' }],
  'pisco': [{ k: 'cognac', t: 'Cognac ou eau-de-vie de raisin' }],
  'vermouth-rouge': [{ k: 'lillet', t: 'Lillet blanc, en plus léger' }, { k: null, t: 'Porto rouge' }],
  'vermouth-sec': [{ k: 'lillet', t: 'Lillet blanc' }, { k: null, t: 'Vin blanc sec' }],
  'campari': [{ k: 'aperol', t: 'Aperol, moins amer' }, { k: 'amaro', t: 'Un amaro' }],
  'aperol': [{ k: 'campari', t: 'Campari, plus amer : un peu moins de dose' }],
  'angostura': [{ k: null, t: 'Un trait de zeste d\'orange et une pincée de cannelle' }],
  'triple-sec': [{ k: null, t: 'Grand Marnier, ou zeste et jus d\'orange avec du sirop' }],
  'liqueur-cafe': [{ k: 'espresso', t: 'Espresso froid avec un trait de sirop de sucre' }],
  'liqueur-creme': [{ k: 'creme-liquide', t: 'Crème liquide avec du sirop de vanille' }],
  'amaretto': [{ k: 'sirop-orgeat', t: 'Sirop d\'orgeat, sans alcool' }],
  'chambord': [{ k: 'creme-cassis', t: 'Crème de cassis' }, { k: 'sirop-framboise', t: 'Sirop de framboise' }],
  'creme-cassis': [{ k: 'chambord', t: 'Liqueur de framboise' }],
  'liqueur-peche': [{ k: 'puree-peche', t: 'Purée de pêche avec un trait de sirop' }],
  'sureau': [{ k: null, t: 'Sirop de sureau, ou une liqueur de fleur' }],
  'maraschino': [{ k: 'liqueur-cerise', t: 'Liqueur de cerise' }],
  'liqueur-cerise': [{ k: 'maraschino', t: 'Marasquin' }],
  'blue-curacao': [{ k: 'triple-sec', t: 'Triple sec : même goût, sans la couleur' }],
  'sirop-sucre': [{ k: 'sirop-canne', t: 'Sirop de canne' }, { k: 'sucre', t: 'Sucre et eau chaude à parts égales' }],
  'sirop-canne': [{ k: 'sirop-sucre', t: 'Sirop de sucre' }],
  'sirop-agave': [{ k: 'sirop-miel', t: 'Sirop de miel' }, { k: 'sirop-sucre', t: 'Sirop de sucre' }],
  'sirop-miel': [{ k: 'sirop-agave', t: 'Sirop d\'agave' }, { k: null, t: 'Miel dilué dans autant d\'eau chaude' }],
  'sirop-orgeat': [{ k: 'amaretto', t: 'Amaretto, moitié dose' }],
  'grenadine': [{ k: 'sirop-framboise', t: 'Sirop de framboise' }],
  'sirop-framboise': [{ k: 'grenadine', t: 'Grenadine' }],
  'sirop-vanille': [{ k: 'sirop-sucre', t: 'Sirop de sucre et une goutte d\'extrait de vanille' }],
  'sucre': [{ k: 'sirop-sucre', t: 'Sirop de sucre, 1 cl pour une cuillère' }],
  'citron-vert': [{ k: 'citron-jaune', t: 'Citron jaune, un peu moins de dose' }],
  'citron-jaune': [{ k: 'citron-vert', t: 'Citron vert' }],
  'jus-pamplemousse': [{ k: 'soda-pamplemousse', t: 'Soda au pamplemousse' }],
  'soda-pamplemousse': [{ k: 'jus-pamplemousse', t: 'Jus de pamplemousse et eau gazeuse' }],
  'jus-canneberge': [{ k: 'grenadine', t: 'Un trait de grenadine dans de l\'eau' }],
  'fruit-passion': [{ k: 'jus-ananas', t: 'Jus d\'ananas' }, { k: 'mangue', t: 'Purée de mangue' }],
  'mangue': [{ k: 'fruit-passion', t: 'Jus de fruit de la passion' }],
  'puree-peche': [{ k: 'liqueur-peche', t: 'Liqueur de pêche, moitié dose' }],
  'creme-coco': [{ k: 'creme-liquide', t: 'Crème liquide et un peu de sucre' }],
  'creme-liquide': [{ k: 'lait', t: 'Lait entier, plus léger' }],
  'lait': [{ k: 'creme-liquide', t: 'Crème allongée d\'eau' }],
  'blanc-oeuf': [{ k: null, t: 'Aquafaba : le jus d\'une boîte de pois chiches, même dose' }],
  'oeuf': [{ k: 'blanc-oeuf', t: 'Blanc d\'œuf seul' }],
  'eau-gazeuse': [{ k: 'tonic', t: 'Tonic, plus amer' }, { k: 'limonade', t: 'Limonade, plus sucrée' }],
  'tonic': [{ k: 'eau-gazeuse', t: 'Eau gazeuse et un zeste' }],
  'ginger-beer': [{ k: 'gingembre', t: 'Eau gazeuse, gingembre frais et sirop' }],
  'limonade': [{ k: 'eau-gazeuse', t: 'Eau gazeuse et sirop de sucre' }],
  'prosecco': [{ k: 'champagne', t: 'Champagne ou crémant' }],
  'champagne': [{ k: 'prosecco', t: 'Prosecco ou crémant' }],
  'menthe': [{ k: 'basilic', t: 'Basilic frais' }],
  'basilic': [{ k: 'menthe', t: 'Menthe fraîche' }],
  'espresso': [{ k: null, t: 'Café soluble fort, refroidi' }],
  'lillet': [{ k: 'vermouth-sec', t: 'Vermouth sec' }],
  'amaro': [{ k: 'campari', t: 'Campari' }],
  'absinthe': [{ k: null, t: 'Pastis, quelques gouttes' }],
  'gingembre': [{ k: 'ginger-beer', t: 'Ginger beer, en plus doux' }]
 },
 mm: {
  'oeufs': [{ k: null, t: 'Une demi-banane écrasée ou 3 c. à soupe de compote par œuf (gâteaux)' }],
  'beurre': [{ k: null, t: 'Huile neutre, 80 g pour 100 g de beurre' }],
  'farine': [{ k: null, t: 'Maïzena, moitié dose, ou poudre d\'amande' }],
  'lait': [{ k: null, t: 'Lait végétal, ou eau et une noix de beurre' }],
  'fromage': [{ k: null, t: 'Un autre fromage à pâte dure (comté, emmental, parmesan)' }],
  'chocolat': [{ k: null, t: 'Cacao en poudre, 3 c. à soupe et 1 c. de beurre pour 30 g' }],
  'sucre': [{ k: null, t: 'Miel ou sirop d\'érable, un quart de moins' }],
  'viande': [{ k: null, t: 'Pois chiches, lentilles ou tofu ferme' }],
  'legumes': [{ k: null, t: 'Légumes surgelés, même poids' }],
  'alcool': [{ k: null, t: 'Bouillon, ou jus de raisin avec un trait de vinaigre' }],
  'cafe': [{ k: null, t: 'Café soluble fort' }],
  'epices': [{ k: null, t: 'Herbes de Provence, ou sel et poivre seulement' }]
 },
 sb: {
  'espresso': [{ k: 'filtre', t: 'Café filtre très serré' }],
  'filtre': [{ k: 'espresso', t: 'Espresso allongé d\'eau chaude' }],
  'lait': [{ k: 'vegetal', t: 'Lait végétal (avoine pour la mousse)' }],
  'vegetal': [{ k: 'lait', t: 'Lait de vache' }],
  'creme': [{ k: 'lait', t: 'Lait entier bien mousseux' }],
  'vanille': [{ k: 'sucre', t: 'Sirop de sucre et une goutte de vanille' }],
  'caramel': [{ k: 'sucre', t: 'Sirop de sucre et une pincée de sel' }],
  'chocolat': [{ k: null, t: 'Cacao en poudre délayé dans un peu de lait chaud' }],
  'sucre': [{ k: 'vanille', t: 'Sirop de vanille' }],
  'matcha': [{ k: 'the', t: 'Thé vert en sachet, bien infusé' }],
  'chai': [{ k: 'the', t: 'Thé noir infusé avec cannelle et gingembre' }],
  'the': [{ k: 'chai', t: 'Concentré de chai' }],
  'fruits': [{ k: null, t: 'Jus de fruits du frigo' }],
  'epices': [{ k: 'vanille', t: 'Sirop de vanille et une pincée de cannelle' }],
  'blender': [{ k: null, t: 'Shaker avec glace pilée' }]
 }
};
