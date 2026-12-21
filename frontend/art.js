// Static interface icons and decorative placeholders. Catalog photos take priority.
const icons={
  mark:'<path fill="currentColor" stroke="none" d="M11 11C-5 12 2-5 10 4Q12 7 11 11M13 11C12-5 29 2 20 10Q17 12 13 11M13 13C29 12 22 29 14 20Q12 17 13 13M11 13C12 29-5 22 4 14Q7 12 11 13"/><circle cx="12" cy="12" r="3" fill="#ffac79" stroke="white"/>',
  bag:'<path d="M4 7h16l1 14H3L4 7Z M8 9V6a4 4 0 0 1 8 0v3"/>',
  store:'<path d="M3 10v11h18V10M5 3h14l3 6a3.33 3.33 0 0 1-6.67 0 3.33 3.33 0 0 1-6.66 0A3.33 3.33 0 0 1 2 9ZM9 21v-7h6v7"/>',
  heart:'<path d="M12 21 3.7 13C-2 7.4 6 0 12 6c6-6 14 1.4 8.3 7Z"/>',
  search:'<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  sort:'<path d="M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4"/>',
  sliders:'<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/>',
  star:'<path d="M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6"/>',
  plus:'<path d="M5 12h14M12 5v14"/>',minus:'<path d="M5 12h14"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>'
};
export function icon(key){
  const root=document.createElement('span');
  root.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+icons[key]+'</svg>';
  return root.firstElementChild;
}
function motif(name){
  if(name.includes('STRAWBERRY'))return `<path fill="#f78473" d="M54 55Q82 47 61 77Q54 86 47 77Q26 47 54 55Z"/><path d="m54 55-11-6q6-2 11 2 5-4 11-2Z" fill="#226747"/><path d="M46 62v1m16-1v1m-8 0v1m-5 6v1m10-1v1m-5 4v1" stroke="ivory"/>`;
  if(name.includes('SKULL'))return `<path fill="#fffbed" d="M46 75a16 15 0 1 1 16 0v6H46Z"/><g fill="#283d39"><circle cx="48" cy="64" r="3"/><circle cx="60" cy="64" r="3"/></g><path d="M51 78v3m6-3v3m-4-9 1-2 1 2" fill="none"/>`;
  if(name.includes('CARS'))return `<path d="M33 72v-7l8-3 6-9h14l8 10 6 2v7Z" fill="#ffca63"/><path d="M44 63h21l-6-7H49Z" fill="ivory"/><circle cx="44" cy="73" r="5" fill="ivory"/><circle cx="65" cy="73" r="5" fill="ivory"/>`;
  return `<g fill="var(--light)" stroke="none"><circle cx="54" cy="57" r="7"/><circle cx="64" cy="64" r="7"/><circle cx="60" cy="75" r="7"/><circle cx="48" cy="75" r="7"/><circle cx="44" cy="64" r="7"/></g><circle cx="54" cy="67" r="5" fill="#ffca63"/>`;
}
const drawings=[
  [/LUGGAGE TAG/, `<path d="M47 32C25 13 54 1 55 14s-12 15-7 21" fill="none" stroke-width="3"/>
    <g transform="rotate(-16 60 60)"><rect x="34" y="28" rx="8" width="52" height="70" fill="var(--deep)"/><rect x="31" y="25" rx="8" width="52" height="70"/>
    <rect x="36" y="30" rx="5" width="42" height="60" stroke-dasharray="2 3" fill="none" stroke-width="1"/>
    <circle cx="57" cy="36" r="3" fill="ivory"/><path d="M57 78 43 64C34 51 50 45 57 54 64 45 80 51 71 64Z" fill="ivory"/></g>`],
  [/PARASOL/, `<g transform="rotate(18 60 55)"><path d="M60 10v80c0 13-14 13-14 1" fill="none" stroke-width="3.5"/>
    <path d="M6 60Q12 21 60 16Q107 21 114 60Q101 49 89 60Q76 49 60 60Q46 49 31 60Q19 49 6 60Z"/>
    <path d="M31 60Q33 31 60 16Q50 43 60 60Q46 49 31 60M89 60Q87 31 60 16Q107 21 114 60Q101 49 89 60" fill="var(--light)"/>
    <path d="M10 49Q19 43 31 50Q44 42 59 50Q73 42 88 50Q98 43 111 49" stroke-width="1.5" fill="none"/></g>`],
  [/BAG|PURSE|BASKET/, `<path d="M50 43C47 0 88 0 84 43M37 43C33 2 73 2 70 43" fill="none" stroke-width="6"/><path d="M50 43C47 0 88 0 84 43M37 43C33 2 73 2 70 43" fill="none" stroke="var(--light)" stroke-width="2.5"/>
    <path d="m82 36 11-4 8 54-13 9-17-11Z" fill="var(--deep)"/><path d="M27 36h57l5 59H19Z"/><path d="M27 43h57m-62 44h65" stroke-dasharray="3 3" fill="none" stroke-width="1.2"/>
    $MOTIF`],
  [/MIRROR|FRAME/, `<g transform="rotate(16 60 55)"><rect x="54" y="52" rx="6" width="12" height="51"/><ellipse cx="60" cy="42" rx="28" ry="33"/><ellipse cx="60" cy="42" rx="22" ry="27" fill="var(--light)"/><path d="M45 43 62 24M47 52l24-26" stroke="white" stroke-width="4"/></g>`],
  [/BOWL|BOX|BIN|TRAY/, `<path d="M18 44Q21 91 60 91T102 44Z" fill="var(--deep)"/><path d="M23 50Q26 86 60 86T97 50Z"/><ellipse cx="60" cy="44" rx="43" ry="15" fill="var(--light)"/><ellipse cx="60" cy="36" rx="43" ry="14"/><ellipse cx="60" cy="31" rx="32" ry="8" fill="var(--light)"/><rect x="51" y="20" width="18" height="11" rx="5"/><path d="M35 62Q60 71 85 62" stroke="var(--light)" stroke-width="4" fill="none"/>`],
  [/MUG|CUP|JUG/, `<path d="M77 43c48-18 34 44-4 34V66c26 8 33-23 5-13Z"/><path d="M18 29h66l-5 50q-1 13-29 13T23 79Z"/><ellipse cx="51" cy="29" rx="33" ry="9" fill="var(--light)"/><path d="m28 49 44 4m-42 9 40 4m-39 10 36 3" stroke="var(--light)" stroke-width="6"/>`],
  [/CLOCK/, `<path d="m34 85-6 12m58-12 6 12M52 15h16m-8 0v10" stroke-width="5"/><path d="M14 38C2 21 25 6 40 16ZM80 16c15-10 38 5 26 22Z"/><circle cx="60" cy="57" r="38"/><circle cx="60" cy="57" r="31" fill="ivory"/><path d="M60 35v22l14 8" stroke-width="4" fill="none"/>`],
  [/BOTTLE|HOTTIE|WARMER/, `<path d="M45 13h30l-4 17q18 7 18 19v36q0 12-13 12H44q-13 0-13-12V49q0-12 18-19Z"/><path d="M45 21h30M34 84h52"/><path fill="var(--light)" d="M60 74 48 61C38 49 54 42 60 52 66 42 82 49 72 61Z"/>`],
  [/CANDLE|LIGHT|LANTERN/, `<path d="M60 7Q78 31 60 34Q43 32 60 7Z" fill="#ffbc49"/><path d="M34 43h52v46q-26 14-52 0Z"/><ellipse cx="60" cy="43" rx="26" ry="7" fill="ivory"/><path d="M60 43V30M33 59l54 10m-54 5 54 10" fill="none"/>`],
  [/TOWEL|QUILT|MAT|CUSHION|NAPKIN/, `<g transform="rotate(-9 60 55)"><rect x="22" y="21" width="74" height="69" rx="5"/><rect x="32" y="16" width="66" height="68" rx="4" fill="var(--light)"/><path d="M44 18v64m14-64v64m14-64v64m14-64v64M33 30h63M33 43h63M33 56h63M33 69h63" stroke="var(--tone)" opacity=".65" stroke-width="6"/></g>`],
  [/.*/, `<path d="M60 37C-3 29 45-12 60 37C75-12 123 29 60 37" fill="var(--light)"/><rect x="23" y="39" width="74" height="53" rx="4"/><rect x="18" y="33" width="84" height="17" rx="3"/><path d="M52 33h16v59H52Z" fill="var(--light)"/><path d="M24 54h72" opacity=".32"/>`]
];
const tones=[
  ['#fbe6df','#ed795f','#fff2db','#cf604e'],['#f7edd7','#eab652','#fff6df','#cf8e38'],
  ['#e3efea','#78b5a0','#f8f9ec','#579182'],['#eae7f7','#a498db','#f8f3ff','#8275b4'],
  ['#e0edf6','#83abd3','#f6faff','#628db9'],['#f8e3ea','#e78ba7','#fff1f5','#c36885']
];
export function artwork(product){
  const box=document.createElement('div');
  box.className='art';
  box.setAttribute('aria-hidden','true');
  const placeholder=()=>{
    const name=product.name.toUpperCase();
    const index=['RED','YELLOW','GREEN','BLACK','BLUE','PINK'].findIndex(word=>name.includes(word));
    const seed=Array.from(product.id).reduce((n,c)=>n+c.charCodeAt(0),0);
    const [bg,tone,light,deep]=tones[index<0?seed%tones.length:index];
    box.style.background=bg;
    box.style.setProperty('--tone',tone);
    box.style.setProperty('--light',light);
    box.style.setProperty('--deep',deep);
    const shape=drawings.find(([pattern])=>pattern.test(name))[1].replace('$MOTIF',motif(name));
    box.innerHTML='<svg viewBox="0 0 120 110" fill="var(--tone)" stroke="#283d39" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="60" cy="99" rx="37" ry="4" fill="var(--deep)" opacity=".18" stroke="none"/>'+shape+'</svg>';
  };
  if(product.image_url){
    const image=new Image();
    image.alt='';
    image.loading='lazy';
    image.onerror=placeholder;
    image.src=product.image_url;
    box.append(image);
  }else placeholder();
  return box;
}
