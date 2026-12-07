// Subgenres per genre. Each one is a set of TMDB keywords (in English, as TMDB stores them).
// To add a subgenre: put its name and the keywords that identify it. A title matches if it has any of them.

export const v_subgenres = {
  Terror: {
    'Slasher e serial killer': ['slasher', 'serial killer', 'psychopath', 'masked killer'],
    'Sobrenatural': ['supernatural', 'supernatural horror', 'ghost', 'haunted house', 'possession', 'demon', 'exorcism', 'curse'],
    'Found footage': ['found footage'],
    'Zumbi': ['zombie', 'zombie apocalypse'],
    'Vampiro': ['vampire'],
    'Monstro e criatura': ['monster', 'kaiju', 'creature', 'giant monster'],
    'Terror psicológico': ['psychological horror', 'psychological thriller', 'paranoia'],
    'Gótico': ['gothic horror', 'gothic'],
    'Sobrevivência': ['survival horror', 'survival'],
    'Folk horror': ['folk horror', 'cult', 'pagan'],
    'Body horror': ['body horror'],
  },
  'Ficção científica': {
    'Viagem no tempo': ['time travel', 'time loop', 'time warp'],
    'Espaço': ['space', 'outer space', 'spacecraft', 'space travel', 'astronaut'],
    'Distopia': ['dystopia', 'post-apocalyptic future', 'totalitarian regime'],
    'Inteligência artificial': ['artificial intelligence (a.i.)', 'robot', 'android', 'cyborg'],
    'Cyberpunk': ['cyberpunk', 'virtual reality'],
    'Alienígenas': ['alien', 'alien invasion', 'extraterrestrial technology'],
  },
  Crime: {
    'Máfia e gângster': ['mafia', 'gangster', 'organized crime', 'yakuza'],
    'Assalto': ['heist', 'bank robbery'],
    'Investigação': ['investigation', 'detective', 'police detective', 'murder investigation'],
    'Serial killer': ['serial killer'],
    'Tráfico': ['drug trafficking', 'drug cartel', 'drug dealer'],
  },
  Drama: {
    'Baseado em fatos': ['based on true story', 'biography', 'historical figure'],
    'Amadurecimento': ['coming of age'],
    'Família': ['family relationships', 'father son relationship', 'mother daughter relationship'],
    'Tribunal': ['courtroom', 'lawyer', 'trial'],
    'Esporte': ['sports', 'boxing', 'football (soccer)', 'basketball'],
  },
  Comédia: {
    'Humor negro': ['dark comedy', 'black comedy'],
    'Paródia': ['parody', 'spoof', 'satire'],
    'Comédia romântica': ['romantic comedy'],
    'Comédia de amigos': ['buddy comedy', 'friendship'],
  },
  Thriller: {
    'Suspense psicológico': ['psychological thriller'],
    'Espionagem': ['spy', 'espionage', 'cia'],
    'Conspiração': ['conspiracy', 'political thriller'],
  },
  Ação: {
    'Artes marciais': ['martial arts', 'kung fu'],
    'Super-herói': ['superhero', 'based on comic', 'superhuman'],
    'Vingança': ['revenge'],
  },
  Fantasia: {
    'Mitologia': ['mythology', 'greek mythology', 'norse mythology'],
    'Magia': ['magic', 'wizard', 'witch'],
    'Contos de fadas': ['fairy tale'],
  },
  Mistério: {
    'Quem matou?': ['whodunit', 'murder mystery'],
    'Detetive': ['detective', 'private detective'],
  },
};

export function subgenresOf(p_genre) {
  return Object.keys(v_subgenres[p_genre] || {});
}

export function matchesSubgenre(p_title, p_genre, p_sub) {
  const v_keywords = v_subgenres[p_genre]?.[p_sub];
  if (!v_keywords) return true;
  const v_have = new Set((p_title.keywords || []).map((k) => k.toLowerCase()));
  return v_keywords.some((k) => v_have.has(k));
}
