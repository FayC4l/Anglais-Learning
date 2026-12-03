# Mission Bilingue

L'appli d'anglais de toute la famille : du premier « hello » jusqu'au niveau C2 et à la préparation du **Cambridge C2 Proficiency**. Explications en français, anglais canadien (les orthographes britannique et américaine sont acceptées).

## Ce qu'il y a dedans

- **Profils familiaux** : écran « Qui joue ? », un profil par personne (prénom, avatar, âge enfant / ado / adulte), progression séparée, sauvegarde par fichier ou par code.
- **Sauvegarde quotidienne** : rappel une fois par jour sur la carte (téléchargement en un clic) et, sur ordinateur avec Chrome ou Edge, fichier de sauvegarde mis à jour automatiquement (Profil → Sauvegarde automatique).
- **Test de placement adaptatif** (A1 → C2) : les questions montent ou descendent selon tes réponses, puis tu commences à la bonne ligne.
- **11 lignes, 55 stations, 11 boss** : leçon narrée, atelier de prononciation, mots, 9 mini-jeux, mission orale ou écrite, test de 15 questions.
- **Niveau 12 : la Tour de Chikh Faycal** : un boss à chaque étage (conjugaison de plus en plus dure, grammaire, révisions, et un boss d'expression écrite tous les 5 étages), 200 cœurs pour toute la montée (un boss perdu, abandonné ou fui = un cœur ; plus de cœurs = retour à l'étage 1, avec une petite scène dramatique ; un ancien code de sauvegarde ou un vieil onglet ne rend pas les cœurs perdus), 20 secondes de plus par question à partir de l'étage 12, les leçons du bloc à réviser avant chaque combat, et au sommet l'examen blanc complet du C2 Proficiency (200 points pour gagner). La tour ne montre que quelques étages et le boss final… et elle a tendance à grandir.
- **Difficulté unique « Moyenne +++ »** pour tout le monde : 85 % pour réussir un test, chrono serré.
- **3 vies par boss** : chaque défaite coûte une vie ; sans vie, toutes les stations du niveau sont « à refaire » et les 3 vies reviennent quand leurs tests sont réussis à nouveau.
- **Boss imprévisibles** : 3 phases (reconnaissance, production, rage), 60 questions réservées par boss, questions générées à l'infini et mémoire anti-répétition (un nouvel essai reprend au plus 20 % des questions du précédent).
- **Générateurs de questions** : conjugaison (≈ 250 verbes, tous les temps, passif), pluriels, comparatifs, nombres, heure, formation des mots, conditionnels…
- **Phrases à trous** : une case par mot attendu, avec le nombre de mots affiché.
- **Anti-triche** (un téléphone ne signale pas les captures d'écran aux sites web : l'appli surveille ce dont la triche a besoin, comme envoyer une capture à une IA) : quitter l'appli ou perdre le focus (fenêtre ou surcouche d'IA ou de recherche) 2 s ou plus pendant une question fait éclater de rire Chikh Faycal et **annule la question** (comptée fausse) ; dans la Tour, un combat ou l'examen final est perdu, et le boss d'écriture change de sujet ; la page est marquée « ne pas traduire », le texte des questions ne peut être ni sélectionné, ni copié, ni traduit, et une page traduite quand même est détectée ; pas de copier-coller dans le boss d'écriture ; sur ordinateur, les raccourcis de capture (Impr. écran, Windows+Maj+S, Cmd+Maj+3/4/5) le font apparaître avant même la dernière touche. Chaque alerte est notée dans le profil et sur l'écran de victoire de la Tour.
- **Chrono généreux** : 10 secondes de plus sur chaque question ; quand le temps est écoulé, la réponse déjà tapée (ou la phrase déjà construite) est envoyée et corrigée au lieu d'être comptée fausse.
- **Conjugueur** de référence et entraînement par verbe.
- **Entraînement du jour** : répétition espacée (5 boîtes) avec les mots étudiés, les erreurs du carnet et ≈ 1 800 mots de lexique par niveau.
- **Atelier d'écriture** : 96 sujets + 8 sujets C2, correcteur intégré (orthographe, ≈ 80 règles sur les fautes typiques des francophones, mots de liaison, temps verbaux, consignes) et **note sur 20** en 4 critères. Option : correction par Claude (clé API à saisir dans le profil).
- **Prépa C2 Proficiency** : Reading & Use of English (parties 1 à 7), Listening, Writing, Speaking, examens blancs notés sur la Cambridge English Scale. Textes 100 % originaux.
- **Tableau de bord** : radar des compétences, niveau estimé, certificats imprimables.
- **Chikh Faycal**, le prof d'anglais de l'app (barbe, gilet crème, cravate et thé à la menthe), pince-sans-rire et bienveillant : répliques, blague du jour (118 jeux de mots expliqués).

## Jouer

Ouvre `index.html` dans Chrome, Edge ou Safari (ou le site GitHub Pages du dépôt). Tout fonctionne hors ligne, sauf la correction par IA.

### Correction par IA (optionnelle)

Dans Profil → « Correcteur IA (optionnel) », colle une clé API Anthropic (console.anthropic.com). La clé reste dans ce navigateur, n'est jamais incluse dans les sauvegardes, et chaque correction est facturée sur le compte de la clé. Modèle par défaut : Claude Opus 5.5.

## Développer

```bash
npm install
npm run validate     # vérifie tout le contenu (niveaux, prononciation, V2)
npm test             # tests unitaires (conjugueur, générateurs, placement, SRS, correcteur…)
npm run build        # régénère index.html (minifié ; --dev pour la version lisible)
npm run smoke        # tests navigateur (Playwright + Chrome/Edge installé)
node tools/climb-tower.mjs   # la Tour en entier comme un joueur parfait (≈ 10 min, build de test)
node tools/monkey.mjs        # des centaines de clics au hasard (ordinateur et téléphone), à la recherche d'erreurs
```

## Contenu

| Fichier | Contenu | Règles |
|---|---|---|
| `content/level-XX.json` | 5 stations par niveau : leçons, mots, phrases, grammaire, lectures | `CONTENT_GUIDE.md` |
| `content/extra-XX.json` | prononciation et missions | `EXTRA_GUIDE.md` |
| `content/boss-XX.json` | 60 questions réservées au boss + répliques | `docs/CONTENT_FORMATS_V2.md` |
| `content/lexicon-XX.json` | 150 mots de plus par niveau (entraînement du jour) | idem |
| `content/placement.json` | 150 questions du test de placement | idem |
| `content/writing.json` | sujets de rédaction | idem |
| `content/humor.json` | répliques de Chikh Faycal et blagues | idem |
| `content/mentor.json` | images de Chikh Faycal (générées par `node tools/mentor-sprites.mjs` depuis `assets/`) | — |
| `content/wordform.json` | formation des mots | idem |
| `content/c2-uoe.json`, `content/c2-papers.json` | épreuves C2 Proficiency | idem |

Code : `src/` (moteur vanilla JS, un seul HTML produit par esbuild). Le code pur (conjugueur, générateurs, anti-répétition, placement, SRS, correcteur) est dans `src/engine/`, `src/placement.js`, `src/srs.js` et `src/writing/`, et testé dans `tests/`.

Licence : le code et le contenu originaux sont sous licence MIT (`LICENSE`). Les données et bibliothèques tierces gardent leur propre licence : `THIRD_PARTY.md`.
