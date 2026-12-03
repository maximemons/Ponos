# Ponos

Ton carnet de santé intime : douleurs, blessures, migraines et cycle, notés jour après jour, avec tes mots et tes photos. Un suivi ou un bilan complet s’envoie en PDF à ton médecin. Pensé pour le téléphone, installable comme une appli (PWA), même base technique que *Bons Comptes* : fichiers statiques, Firebase Auth (Google) + Firestore, service worker.

*Ponos* : dans la mythologie grecque, la personnification de la peine et de l’effort.

## Le carnet

- **Ma liste** : ce que tu peux suivre, rangé en quatre catégories. Au premier lancement, elle contient une liste de base :
  - *Douleurs* : Migraine, Mal de tête, Mal de dos, Douleur cervicale, Douleur articulaire, Mal de ventre, Mal de dents ;
  - *Blessures* : Entorse, Tendinite, Bleu / Contusion, Coupure / Plaie, Brûlure, Fracture, Élongation / Claquage ;
  - *Cycle* : Règles, Syndrome prémenstruel, Douleur d’ovulation ;
  - *Autres* : Fièvre, Allergie, Fatigue.

  Chaque élément a un nom, une icône, une encre (couleur) et une liste de symptômes proposés. **Tout se modifie ou se supprime**, y compris les éléments de base ; « Restaurer les éléments de base » remet ceux qui manquent.
- **Un suivi** : une douleur ou une blessure précise, créée depuis un élément de la liste (« Entorse cheville droite », « Migraine de décembre »). Il a un titre, une zone du corps (facultative), une date de début et un contexte (comment c’est arrivé). Il est *en cours* ou *terminé* (et peut être rouvert).
- **Les pages du jour** : chaque jour (ou plusieurs fois par jour, avec l’heure), on note :
  - l’**intensité** de 0 à 10 (ou rien),
  - le **flux** pour le cycle (traces, léger, moyen, abondant),
  - les **symptômes** (ceux proposés par la liste, plus les tiens),
  - les **soins et médicaments**,
  - un **texte libre** sur papier ligné,
  - jusqu’à **6 photos** (appareil photo ou galerie), affichées en vignettes (appui pour voir en grand).

  Une page notée avant la date de début du suivi avance cette date automatiquement.
- **Accueil** : les suivis en cours, avec leur bande des 14 derniers jours, et un rappel des suivis pas encore notés aujourd’hui.
- **Fiche d’un suivi** : jours notés, intensité moyenne et pic, courbe jour par jour, puis le journal du plus récent au plus ancien (« Jeudi 3 décembre — Jour 4 »).
- **Calendrier** : chaque jour noté est teinté selon l’intensité, avec un point par suivi et une goutte pour le cycle. Un appui sur un jour montre ce qui a été noté et permet d’ajouter une page à ce jour.

## Mes médecins et le bilan PDF

Dans **Mon profil** (appui sur l’avatar) :

- **Mes infos pour les bilans** : nom affiché et date de naissance (facultative), imprimés en tête des PDF.
- **Mes médecins** : prénom, nom, spécialité, e-mail et **lien Doctolib**. Le bouton « Prendre RDV » ouvre directement la page Doctolib du médecin.
- **Bilan complet** : un PDF de tous les suivis sur une période (1 mois, 3 mois, 12 mois ou tout), avec ou sans les suivis terminés, avec ou sans les photos.

Un **suivi seul** s’envoie aussi depuis sa fiche (« Envoyer au médecin » ou l’avion en haut à droite).

Le PDF (A4) contient : le patient, la période, le médecin destinataire, un sommaire, puis pour chaque suivi ses dates, statistiques, symptômes les plus fréquents, contexte, courbe d’intensité et le journal jour par jour (intensité, flux, symptômes, soins, notes, photos).

**Envoi par e-mail** : le panneau propose le médecin (son e-mail est repris de sa fiche), un message modifiable et le PDF :

- sur téléphone (et navigateurs qui savent partager des fichiers) : le partage natif ouvre l’appli d’e-mail **avec le PDF en pièce jointe**. Le partage ne peut pas remplir le destinataire : l’adresse du médecin est copiée, il suffit de la coller ;
- ailleurs : le PDF est téléchargé et l’appli d’e-mail s’ouvre pré-remplie (destinataire, objet, message) ; il reste à glisser le fichier dans le message ;
- « Télécharger » garde simplement le PDF.

Le PDF est fabriqué dans le navigateur (jsPDF, embarqué dans `js/vendor`, mis en cache) : il fonctionne hors ligne et ne passe par aucun serveur tiers. Une appli web ne peut pas envoyer un e-mail toute seule : un envoi automatique demanderait une Cloud Function et un service d’e-mail (offre Blaze), ce qui ferait transiter des données de santé par un serveur.

## Compte

- Connexion **Google** uniquement.
- Les données restent consultables et modifiables hors connexion grâce au cache local de Firestore ; une page écrite hors ligne est synchronisée au retour du réseau.
- **Se déconnecter** efface aussi ce cache de l’appareil.
- **Exporter mon carnet (JSON)** et **Tout effacer** sont dans Mon profil.

## Charte graphique : un carnet sobre

- **Esprit** : un carnet de papier, sans décor. Fond ivoire, pages blanches cassées bordées d’un filet fin, beaucoup d’espace. Les dates sont en italique comme dans un journal, et seules les zones d’écriture libre gardent de fines lignes de cahier.
- **Logo** : un carnet fermé avec la ligne du pouls et un signet sanguine. Fichiers : `favicon.svg`, `favicon.ico`, `icons/`.
- **Couleurs** : une seule couleur d’accent (sanguine), le reste en encre et papier.

  | Rôle | Clair | Sombre |
  |---|---|---|
  | Fond | `#F6F3ED` | `#151412` |
  | Surface (pages) | `#FFFDF9` | `#1D1C19` |
  | Texte, boutons principaux | `#1F1E1C` / `#23262E` | `#ECE7DE` |
  | Texte secondaire | `#77716A` | `#9C958A` |
  | Filets | `#E5DFD4` | `#33302A` |
  | Accent (signet, liens, PDF) | `#A4473F` | `#D9877B` |

  Encres des suivis, discrètes (icône et surtitre seulement) : encre bleue, violette, bordeaux, rose, rouille, ocre, sapin, sépia, ardoise.
  Intensité : `#93AA9A` (aucune), `#C7AA5E` (légère), `#D38A52` (modérée), `#C35B48` (forte), `#973840` (insupportable).
- **Typographie** : *Newsreader* (serif éditoriale) pour les titres, les dates, les chiffres et le texte du journal ; *Inter* pour l’interface (Google Fonts).
- **Formes** : cartes arrondies à filet fin, boutons et filtres en pilule, photos en vignettes arrondies. Le PDF reprend la même sobriété : en-tête typographique, filet sanguine, pas d’aplat.

---

## Mise en route Firebase

Projet : `ponos-cc582` (déjà renseigné dans `js/firebase-config.js` et `.firebaserc`).

1. **Authentication › Méthodes de connexion** : activer **Google**.
2. **Firestore Database** : créer la base (mode production, région `europe-west1` conseillée, ou `europe-west9` Paris).
3. Publier les règles :
   ```
   firebase deploy --only firestore
   ```
4. **Authentication › Paramètres › Domaines autorisés** : ajouter le domaine d’hébergement s’il ne s’agit pas de `ponos-cc582.web.app` (ex. `monpseudo.github.io`).

Pas de Firebase Storage ni de Cloud Function : l’offre gratuite Spark suffit.

### Héberger

```
npm install -g firebase-tools
firebase login
firebase deploy --only hosting
```

Compatible aussi GitHub Pages (fichiers statiques, aucune compilation). Le service worker demande du HTTPS (ou `localhost`). En local : `npx serve .` puis `http://localhost:3000`.

## Données de santé

Ponos manipule des **données de santé**, des données sensibles au sens du RGPD. Elles sont rangées sous le compte de l’utilisateur et protégées par les règles Firestore : **seul le propriétaire du compte peut les lire ou les écrire**, aucune autre personne ni aucun autre compte n’y a accès.

- Hors ligne, une copie est gardée dans le navigateur ; elle est effacée à la déconnexion.
- Les PDF sont générés dans le navigateur ; ils ne sortent de l’appareil que quand l’utilisateur les partage. Le panneau d’envoi rappelle de vérifier l’adresse, et de préférer une messagerie de santé sécurisée quand le médecin en utilise une.
- Supprimer un suivi efface ses pages et ses photos ; « Tout effacer » vide le compte.
- Pour un usage au-delà d’un usage personnel (plusieurs utilisateurs, mise à disposition du public), l’hébergement de données de santé en France relève de la certification HDS et des obligations du RGPD : à vérifier avant d’ouvrir l’appli à d’autres personnes.

La clé `apiKey` d’une app web Firebase n’est pas un secret (elle identifie le projet) ; pour plus de sécurité, restreins-la aux domaines de l’appli dans Google Cloud Console › API et services › Identifiants.

## Structure

```
index.html
css/style.css            style « carnet sobre », clair et sombre
js/firebase-config.js    configuration et initialisation Firebase
js/app.js                connexion, navigation, carnet, suivis, pages du jour, calendrier, liste,
                         profil, médecins, bilan PDF et envoi, export
js/catalog.js            liste de base (douleurs, blessures, cycle, autres), icônes, encres, intensité
js/images.js             réduction des photos dans le navigateur (JPEG < 700 Ko + miniature)
js/report-pdf.js         bilan / suivi au format PDF (A4), généré dans le navigateur
js/vendor/               jsPDF 4.2.1 (licence MIT), chargé à la première utilisation
sw.js                    service worker : appli hors ligne
firestore.rules          règles d’accès par compte
firestore.indexes.json   index (aucun nécessaire)
firebase.json            Firestore et Hosting
manifest.webmanifest     installation sur l’écran d’accueil
icons/                   icônes de l’appli
```

Données Firestore :

```
users/{uid}                              seeded (liste de base créée), profile { name, birthDate }
users/{uid}/types/{id}                   Ma liste : name, kind ("douleur" | "blessure" | "cycle" | "autre"),
                                         icon, color, symptoms [], key (éléments de base), order
users/{uid}/doctors/{id}                 firstName, lastName, specialty, email, doctolib (https://…)
users/{uid}/episodes/{id}                un suivi : typeId, typeName, kind, icon, color, symptoms (recopiés),
                                         title, zone, startDay, endDay ("AAAA-MM-JJ" ou null),
                                         status ("open" | "closed"), notes,
                                         résumé calculé : days { "AAAA-MM-JJ": intensité max | -1 },
                                         entryCount, lastDay, lastIntensity, maxIntensity, avgIntensity, cover
users/{uid}/episodes/{id}/entries/{eid}  une page : day, time, intensity (0–10 | null), flow, symptoms [],
                                         care, note, photos [{ fileId, thumb }]
users/{uid}/episodes/{id}/files/{fid}    photo en taille réelle (type "photo", data : data URL, entryId)
```

Les photos sont stockées dans Firestore (pas de Firebase Storage) : une miniature dans la page, l’image complète dans `files`.
