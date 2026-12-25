// Erzähltexte für das Sammlungs-Menü. Zahlen wie Kosten, Reichweite und Schaden kommen live aus
// TOWER_DEFS und FOLD_TOOL_DEFS in main.ts. Hier stehen nur Regeln, die der Code so umsetzt.

export type EntryInfo = { blurb: string; pros: string[]; cons: string[]; tip: string; bonus?: string };

export const TOWER_INFO: Record<string, EntryInfo> = {
  watchtower: {
    blurb: 'Der Allrounder. Der Wachturm feuert schnell kleine Papierpfeile auf den Käfer, der am weitesten vorne läuft.',
    pros: ['Hohe Feuerrate bei kleinem Preis', 'Trifft auch fliegende Käfer'],
    cons: ['Wenig Schaden pro Schuss', 'Nur mittlere Reichweite'],
    tip: 'Auf einer 90°-Wand bekommt er +75% Reichweite und +38% Schaden.',
  },
  crane: {
    blurb: 'Der Scharfschütze. Der Kranich schießt langsam, aber weit und hart.',
    pros: ['Große Reichweite', 'Viel Schaden pro Schuss', 'Trifft auch fliegende Käfer'],
    cons: ['Langsame Feuerrate', 'Teuer'],
    tip: 'Stelle ihn an lange Geraden. Auf einer 90°-Wand wächst seine Reichweite um 75%.',
  },
  mortar: {
    blurb: 'Die Artillerie. Der Mörser wirft Kugeln mit Flächenschaden und räumt Käfergruppen auf.',
    pros: ['Flächenschaden gegen Gruppen'],
    cons: ['Langsame Feuerrate', 'Trifft Flieger nur von einer Wand oder einem Kirigami-Podest aus'],
    tip: 'Auf einer 90°-Wand oder einem Kirigami-Podest schießt er eine rote Piercing-Kugel quer übers Blatt, die jeden Käfer auf ihrem Weg trifft.',
  },
  prism: {
    blurb: 'Der Spiegel-Strahl. Das Prisma feuert einen Laser, der alles auf seiner Linie trifft.',
    pros: ['Sehr große Reichweite', 'Der Strahl trifft alles entlang seiner Linie'],
    cons: ['Mittlerer Schaden pro Treffer'],
    tip: 'An einer aufgestellten 90°-Wand prallt der Strahl ab und läuft quer übers Blatt weiter. Jeder Abprall gibt +35% Schaden, bis zu zweimal.',
  },
  ink: {
    blurb: 'Nasse Tinte. Der Kalligrafie-Pinsel klatscht Tinte auf die Straße, die Käfer bremst und ätzt.',
    pros: ['Bremst Käfer auf den Tintenflecken', 'Flächenschaden um den Einschlag', 'Beim Hochfalten auf Lv 2 wählst du eine Tinte: Rot (verwundbar), Türkis (oben und unten), Gold (mehr Papier) oder Glut (Brand)'],
    cons: ['Langsame Feuerrate', 'Trifft Flieger nur von einer Wand oder einem Kirigami-Podest aus'],
    tip: 'Ein 180°-Flip stempelt die nasse Tinte als Rorschach-Abdruck an die Spiegelstelle über der Falzlinie, auf derselben Blattseite.',
  },
  ridge: {
    blurb: 'Der Gratwächter steht nur auf einer aufgestellten 90°-Wand und schießt eine Linie quer durch alle Käfer auf seinem Weg.',
    pros: ['Durchbohrt mehrere Käfer in einer Linie', 'Hat auf der Wand immer den Wandbonus'],
    cons: ['Steht nur auf einer 90°-Wand', 'Ruht, sobald die Wand wieder flach liegt'],
    tip: 'Ein Skorpion drückt eine einzelne Wand flach. Stütze sie mit einer zweiten Wand im rechten Winkel.',
  },
  snapper: {
    blurb: 'Das Klappmaul ist eine Falle. Es sitzt auf einem Scharnier und schnappt zu, sobald seine Falz auf- oder zuklappt.',
    pros: ['Hoher Flächenschaden im Umkreis', 'Schnappt beim Auf- und beim Zuklappen'],
    cons: ['Schießt nie von allein', 'Schnappt nur, wenn du die Falz umlegst', 'Beim Pausieren schnappt es nicht'],
    tip: 'Schalte die Falz um, wenn viele Käfer in der Nähe sind. Jedes Umlegen zählt als Knick, beim vierten reißt die Falz.',
  },
  stapler: {
    blurb: 'Der Tacker ist billig und schnell. Seine Heftklammern bremsen getroffene Käfer kurz. Er steht nur auf flachem Papier.',
    pros: ['Sehr günstig', 'Hohe Feuerrate', 'Bremst getroffene Käfer'],
    cons: ['Kurze Reichweite', 'Wenig Schaden', 'Ruht auf gefalteten Flächen (Wand, Pleat, Flip)'],
    tip: 'Stelle ihn an eine Kurve der Straße. Er bremst die Käfer, während stärkere Türme feuern.',
  },
  pinwheel: {
    blurb: 'Das Windrad macht keinen Schaden. Alle 2,6 Sekunden bläst es alles in seinem Blickfeld ein Stück die Straße entlang, dorthin, wohin es zeigt: Gegen die Käfer gedreht wirft es sie zurück, mit ihnen gedreht trägt es sie voran.',
    pros: ['Wer an einer Wand hängt, stürzt ab', 'Holt Segler vom Himmel', 'Verteilt Tintenkleckse zu breiten Pfützen'],
    cons: ['Kein Schaden ohne Wand', 'Bläst nur nach vorn', 'Denselben Käfer erst nach 3 Sekunden wieder'],
    tip: 'Lass die Käfer erst hoch klettern. Stell das Windrad an die Wand und dreh es so, dass es an ihr entlang nach oben bläst.',
  },
  lantern: {
    blurb: 'Die Laterne macht keinen Schaden. In ihrem Schein verbirgt das Papier niemanden: Deine Türme treffen dort auch, wer unter dem Blatt läuft oder unter einer Klappe steckt.',
    pros: ['Zeigt Käfer auf der Unterseite', 'Zeigt Käfer unter einer Klappe', 'Leuchtet auch unter einer Klappe weiter'],
    cons: ['Kein Schaden', 'Kleiner Schein', 'Hilft nur Türmen, die in ihren Schein reichen'],
    tip: 'Eine Klappe trägt die Laterne mit. Bring ihren Schein dorthin, wo die Straße läuft und deine Türme hinreichen.',
  },
};

export const FOLD_INFO: Record<string, EntryInfo> = {
  wall: {
    blurb: 'Die Wand klappt die Papierhälfte hinter der Falzlinie um 90° nach oben. Türme auf der Wand sehen weiter und treffen härter.',
    pros: [
      'Türme auf der Wand: +75% Reichweite und +38% Schaden',
      'Mörser schießen von der Wand eine Piercing-Linie',
      'Der Prisma-Strahl prallt an ihr ab',
    ],
    cons: ['Ein Skorpion drückt eine einzelne Wand flach'],
    tip: 'Zwei Wände im rechten Winkel stützen sich. Dann wird der Skorpion betäubt und verletzt.',
  },
  pleat: {
    blurb: 'Der Pleat schiebt beide Blatthälften zusammen und wirft einen Grat auf. Das Band um die Falzlinie ist drei Einheiten breit.',
    pros: ['Käfer auf dem Grat laufen 50% langsamer', 'Zieht beide Kartenhälften zusammen'],
    cons: ['Türme im Band stehen schräg', 'Teurer als die Wand'],
    tip: 'Lege ihn dorthin, wo die Straße die Falzlinie kreuzt. Dort bremst er jeden Käfer.',
  },
  flip: {
    blurb: 'Der Flip klappt die Hälfte um 180° auf die andere Seite. Die Rückseite liegt oben, und was darauf gedruckt ist, gilt. Er bleibt zu, bis du ihn öffnest.',
    pros: [
      'Stempel: 30 Schaden und 0,85 s Betäubung unter der Klappe, alle 6 Sekunden für alle Flips zusammen',
      'Holt Käfer von der Unterseite nach oben, auch wenn du ihn wieder öffnest',
      'Kopiert Tinte als Rorschach-Abdruck',
    ],
    cons: [
      'Die teuerste Falz',
      'Was unter der Klappe liegt, ist zugedeckt: Türme ruhen, Käfer sind nicht zu treffen',
      'Kein Turm darf dadurch auf der Straße landen',
    ],
    tip: 'Prüfe vorher, wo deine Türme nach dem Umschlag liegen.',
  },
  kirigami: {
    blurb: 'Kirigami schneidet ein einzelnes 1×1-Feld frei und hebt es dauerhaft als Podest an, ohne die Nachbarfelder umzuklappen.',
    pros: ['Betrifft nur ein Feld', 'Bleibt dauerhaft stehen', 'Mörser schießen vom Podest eine Piercing-Linie'],
    cons: ['Weniger Reichweitenbonus als die Wand (+55% statt +75%)', 'Hebt nur einen Turm'],
    tip: 'Ideal für einen einzelnen starken Turm an einer Kurve.',
    bonus: '+55% Reichweite und +38% Schaden',
  },
};

export const FREE_PLAY_RULES = [
  'Im Freien Spiel nutzt sich jede Falz ab. Sie hält drei Umschaltungen, beim vierten Knick reißt sie.',
  'Jede Falz kostet 25% mehr pro bereits vorhandener Falz.',
  'Beim Entfernen gibt es nur 50% des bezahlten Preises zurück.',
];
