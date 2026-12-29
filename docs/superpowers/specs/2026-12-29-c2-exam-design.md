# Prépa C2 et examen final — design

Date : 2026-12-29 · Branche : `monster-learning`

Remplace la partie « Examen blanc » du §4.8 de `2026-10-02-monster-learning-design.md` (versions courte et complète).

## 1. But

- **S'entraîner** au Cambridge C2 Proficiency dans les conditions de l'examen : mêmes épreuves, mêmes chronos, même
  barème, puis la correction.
- **Terminer la Tour par un vrai examen** : des textes jamais vus, un seul essai par code, et un humain qui vérifie que
  la bonne personne a passé l'épreuve avant de donner la récompense.

Tout reste dans un fichier HTML sans serveur, sur un site et dans un dépôt **publics**.

## 2. Décisions

| Décision | Pourquoi |
|---|---|
| Trois épreuves chronométrées : Reading & Use of English (90 min, 53 questions), Listening (50 min au plus, 30 questions), Writing (90 min, 2 textes). Pause permise entre deux épreuves, jamais pendant. | C'est le format Cambridge, et environ 4 heures d'affilée seraient trop longues à la maison. |
| Le même moteur (`sitPaper`) pour les épreuves blanches et l'examen final. | On s'entraîne sur l'écran exact du jour J. Seules changent la correction (jamais montrée à l'examen) et la sanction. |
| Les trois épreuves sont **toujours passées jusqu'au bout** : une épreuve faible n'arrête pas l'examen. Après chacune, le candidat voit son score et la moyenne qu'il reste à faire. | Même un examen perdu donne le niveau dans les quatre compétences. |
| **80 % de moyenne pour réussir** (`PASS_PERCENT`, `finalScore()`) : moyenne simple de Reading, Use of English, Listening et Writing, chacune en points obtenus / points possibles. En dessous : examen perdu, un cœur en moins, nouveau code. | Un seul chiffre, facile à comprendre, et plus sévère que la vraie barre : le C2 commence vers 60 % des points. |
| L'échelle Cambridge reste affichée à côté du %, avec le barème publié par Cambridge arrondi vers le bas. Elle ne décide pas de la réussite. | Le candidat se situe par rapport au vrai examen (C2 à partir de 200). |
| Une compétence sous 200 rattrapée par les autres est **signalée à Faycal**. | Une moyenne peut cacher une compétence faible. |
| Textes de l'examen publiés **chiffrés**, ouverts par un code. | Le dépôt est public : en clair, les textes et les corrigés seraient à portée de recherche. |
| Un code = un essai, donné par Faycal ; un autre sujet à l'essai suivant. | Pas d'essais à répétition jusqu'à tomber juste. |
| L'ordre des choix est mélangé pour chaque candidat. | « La réponse à la 3 est B » ne sert à personne d'autre. |
| Quitter l'appli, fermer la page ou abandonner pendant une épreuve = examen perdu, un cœur en moins. | C'est la règle de la Tour, et c'est ainsi qu'on envoie une capture à une IA. |
| Le micro écoute s'il y a une voix. Dans la Tour, un avertissement puis la question est annulée ; à l'examen, chaque voix est **seulement notée**. | Parler à une IA sur un autre appareil ne se voit pas à l'écran. Mais une voix peut venir de la famille : après des heures d'épreuve, c'est à Faycal de juger, pas à un détecteur. |
| Micro coupé pendant le Listening. | Les enregistrements sont des voix, et un micro ouvert baisse le son sur iPhone. |
| Correcteur propre au C2 (`exam/writing.js`) : structures complexes, étendue du vocabulaire, longueur des phrases, idées du sujet, plafonds. | Celui de l'atelier compte les fautes : un texte B1 sans faute y obtenait 17/20. |
| Rien n'est gagné sans la **signature de Faycal**, avec un second type de code. | Aucune mesure automatique ne prouve qui a passé l'examen. |
| Une victoire obtenue avec l'ancien examen attend aussi : Faycal la signe, ou le nouvel examen est passé. L'étage, les cœurs et les XP sont gardés, même si ce nouvel examen est raté (`towerSafe`). | L'ancien examen ne laisse rien à vérifier : textes publics, durée non mesurée, aucune copie gardée. |

## 3. Architecture

| Module | Rôle |
|---|---|
| `src/exam/format.js` | Épreuves, barème, score final, mélange des choix, correction, signes à regarder de près, questions de contrôle. Pur. |
| `src/exam/writing.js` | Note sur 20 d'un texte au niveau C2. Pur. |
| `src/exam/crypto.js` | Codes et chiffrement, partagé par l'app et l'outil de scellement. |
| `src/screens/exam.js` | Passer une épreuve (une horloge, trois écrans), la noter, montrer la correction. |
| `src/screens/c2.js` | Prépa : épreuves blanches et exercices par partie. |
| `src/screens/final.js` | Examen final : code, épreuves, résultat, contrôle et signature. |
| `src/voice.js` | Détection d'une voix. `src/anticheat.js` décide de la suite. |
| `tools/seal-exam.mjs`, `tools/exam-check.mjs` | Vérifier les sujets, les chiffrer, produire codes et corrigés. |

### 3.1 Flux de données

```text
private/ (jamais publié)                      dépôt et site publics
  sujets ──► exam-check ──► seal-exam ──────► content/exam-vault.json ──► build ──► index.html
  private/audio/<id>.mp3 ──► seal-exam ─────► audio/exam/<nom au hasard>.bin
  codes ──► feuille de Faycal                 audio/c2/<id>.mp3 (entraînement, en clair) ──► build

dans le navigateur
  code d'accès ──► clé ──► sujet déchiffré (en mémoire) ──► choix mélangés ──► épreuve
    ──► notes ──► profil et registre de l'appareil ──► après les trois épreuves : 80 % de moyenne
    ──► code de validation ──► dossier et contrôle ──► signature ──► victoire
```

- **Chiffrement** : AES-GCM avec une clé maîtresse au hasard. Chaque code enveloppe cette clé (PBKDF2, 600 000
  itérations). L'étiquette de chaque morceau est authentifiée : deux morceaux ne peuvent pas être échangés.
- **En mémoire seulement** : le sujet ouvert n'est jamais enregistré. Page fermée entre deux épreuves = même code à
  retaper.
- **État** : l'examen en cours vit dans la Tour du profil (`tower.exam`), les essais perdus dans `tower.exams`, la
  signature dans `tower.verified`. Le tout est recopié dans le registre de l'appareil, comme les cœurs : une vieille
  sauvegarde ne ramène pas une épreuve. Les épreuves blanches sont dans `state.c2.papers`.
- **Voix** : le son est analysé par blocs d'environ 50 ms, en mémoire. L'app cherche un son assez fort, avec une hauteur de
  voix, qui dure. Rien n'est enregistré ni envoyé ; les sons de l'app elle-même sont ignorés. Un micro pris par une
  autre appli est noté aussi.
- **Alertes de l'examen** : gardées avec l'examen (`tower.exam.alerts`) en plus du profil, pour qu'une vieille sauvegarde ne
  les efface pas. Une voix y est notée une fois par minute au plus.
- **Seul envoi possible** : si une clé API est enregistrée, Faycal peut demander l'avis de Claude sur un texte pendant
  le contrôle.

### 3.2 Contrôle de Faycal

1. Le dossier : code utilisé, durées, alertes, notes, signes à regarder de près (trop vite, texte sans corrections,
   collages refusés), compétence sous 200 rattrapée par les autres. Rien de tout cela n'élimine automatiquement.
2. Quatre questions tirées des **bonnes** réponses du candidat, avec la réponse attendue.
3. Ses deux textes, avec des mots à lui faire expliquer.
4. Deux minutes d'oral sur un sujet au hasard.
5. Quatre cases à cocher, puis signer, refuser (examen à repasser, un cœur en moins) ou décider plus tard.

## 4. Gestion des erreurs

- Navigateur trop ancien, page sans https ou examen absent : message clair, aucun code demandé.
- Code faux, déjà utilisé ou différent de celui de l'examen en cours : refusé, sans perdre de cœur.
- Micro refusé ou pris : l'épreuve ne commence pas, rien n'est perdu. Pas de micro : elle commence, et c'est noté.
- Enregistrements impossibles à télécharger : rien n'a commencé. Écoute sans son : elle ne compte pas.
- Pas de voix anglaise ni d'enregistrement : le Listening ne peut pas commencer sur cet appareil.
- Écran que le téléphone refuse de garder allumé (économie d'énergie) : dit avant l'épreuve, rien n'est commencé.
- Candidat qui déplace son propre paragraphe ou annule une frappe : permis. Seul un texte venu d'ailleurs est refusé.
- Temps écoulé : la copie est ramassée et notée telle quelle.

## 5. Limites

- **Un deuxième téléphone utilisé en silence est indétectable.** L'app rend la triche plus difficile et plus visible,
  elle ne l'empêche pas. C'est le contrôle en personne qui compte.
- **Le micro se trompe dans les deux sens** : une télé allumée en plein combat passe pour une voix (un avertissement et
  jusqu'à deux questions perdues) avant d'être ignorée, et une voix très basse peut passer inaperçue.
- **L'oral est jugé par Faycal**, sans barème ni note. Le score final ne couvre que les quatre autres compétences.
- **Une moyenne compense** : on peut réussir avec une compétence sous le C2. L'app le signale, Faycal décide.
- **Ce n'est pas un certificat officiel.** Les textes sont originaux et n'ont pas été étalonnés sur de vrais candidats :
  80 % ou 200 ici est une estimation, pas une promesse de réussite chez Cambridge.
- **Le correcteur des textes mesure la langue, pas le sens.** Il repère les idées du sujet par des mots-clés : un texte
  riche mais creux ou illogique peut passer. Faycal doit lire les deux textes avant de signer.
- **Deux sujets seulement.** Au troisième essai, le premier sujet revient : il faudra en écrire d'autres.
- **Pas de serveur.** Un code utilisé est mémorisé par l'appareil, pas en ligne : la feuille de Faycal, où chaque code
  est barré, fait foi, et le dossier affiche le code utilisé. L'app ne résiste pas non plus à quelqu'un qui sait
  fouiller le navigateur.
- **Voix de synthèse** : aucun enregistrement n'existe à cette date. La difficulté du Listening dépend donc des voix de
  l'appareil.
- **Les épreuves blanches ne sont pas tout à fait l'examen** : en partie 3 du Listening, il y a 3 choix au lieu de 4.
- **`private/` n'existe que sur un ordinateur** : sans copie de sauvegarde, sujets et codes peuvent être perdus.

## 6. Tests

- `npm test` : barème, correction, mélange des choix, codes et chiffrement, rien de lisible dans l'examen publié,
  `private/` jamais suivi par git, note C2 des textes (B1 sans faute sous 12/20, modèles C2 au-dessus), voix contre
  bruits.
- `node tools/smoke-exam.mjs` : l'examen final sur un écran de téléphone, avec un faux sujet et des codes de test.
- `node tools/smoke-voice.mjs` : la règle du silence, avec un faux micro.
- `node tools/climb-tower.mjs` : les 50 étages, l'examen et la signature.
