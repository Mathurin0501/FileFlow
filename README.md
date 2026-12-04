# FileFlow v2.1

FileFlow réunit les 49 choix du questionnaire dans sept catégories. Le catalogue offre une recherche, des favoris et un mode à fort contraste. Une fois un fichier traité, tu peux télécharger le résultat ou le réutiliser dans un autre outil.

## Outils

- **PDF** — Fusion, séparation, réorganisation et rotation, compression par réencodage des pages, export d’images, création depuis des images, filigranes, numérotation et OCR local en français ou en anglais.
- **Images** — Conversion, taille, qualité, recadrage par pourcentages ou ratio, rotation, miroir, icônes PNG et assemblage en planche.
- **Archives** — ZIP stocké, ZIP compressé, ZIP chiffré AES‑256, archive de dossier, renommage par lot, extraction ZIP, TAR, GZ et 7z.
- **Documents** — CSV ↔ JSON, nettoyage CSV, JSON lisible, Excel vers CSV, aperçu textuel Office, extraction et comparaison du texte.
- **Médias** — Conversion et découpe audio, extraction audio, découpe et réencodage vidéo, capture d’une image. Le lecteur local aide à renseigner les temps de début, de fin ou de capture.
- **Confidentialité** — Retrait des métadonnées par réencodage d’images, informations de fichiers, comparaison du SHA‑256, reconnaissance de signatures et masquage de zones d’un PDF par reconstruction des pages. L’effacement des fichiers vide l’espace de travail en mémoire.
- **Organisation** — Lots d’images, réglages mémorisés, suivi et annulation, enchaînement, contraste, installation et préparation du hors connexion.

## Formats et environnement

Pour toutes les fonctions, ouvre le site en **HTTPS** ou via un serveur local avec une adresse de bouclage. L’ouverture directe d’`index.html` permet d’essayer des fonctions simples. Les bibliothèques de rendu PDF et de 7z, l’installation et la préparation hors connexion ont besoin d’un serveur. Aucune compilation ou installation npm n’est nécessaire.

Le navigateur doit prendre en charge les formats multimédias utilisés. L’audio s’exporte en WAV et, selon le navigateur, en Opus ou AAC. La vidéo s’exporte en WebM ou MP4 lorsque l’encodeur est disponible. L’encodage vidéo peut prendre la durée du passage. HEIC, TIFF et AVIF dépendent du décodeur du navigateur. Les aperçus Office donnent le texte ou les valeurs des feuilles pour les formats Office modernes, avec une présentation simplifiée.

Pour masquer des zones du PDF, le document est reconstruit à partir des pixels. Vérifie visuellement la position des zones avant de partager le résultat. Cette méthode fait perdre les éléments interactifs et le texte sélectionnable du PDF d’origine. La compression raster d’un PDF peut augmenter la taille de documents déjà optimisés et simplifier leur contenu.

Les fichiers sont traités localement. Les favoris et réglages peuvent être mémorisés dans le navigateur. Les mots de passe d’archives sont exclus des réglages mémorisés. Le cache hors ligne contient les ressources statiques du site. Les licences des bibliothèques et modèles sont dans `vendor/`.

## Publier avec GitHub Pages

1. Décompresse **FileFlow-v2.1.zip**. Le dossier contient directement `index.html`, `.nojekyll`, `vendor/` et les autres fichiers du site.
2. Crée ou réutilise un dépôt public dédié à FileFlow. Copie le contenu du dossier décompressé à la racine du dépôt. Garde le dossier `vendor/` et ses sous-dossiers. GitHub Desktop permet d’envoyer tous les fichiers ensemble. L’interface Web accepte 100 fichiers par envoi.
3. Valide les fichiers sur `main` et envoie les changements à GitHub. Dans le dépôt, ouvre **Settings → Pages**, choisis **Deploy from a branch**, puis `main` et `/(root)`.
4. Ouvre l’adresse HTTPS affichée dans **Settings → Pages**. Pour le hors connexion, clique sur **Préparer le hors connexion** en bas de FileFlow.

[Configurer GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Ajouter des fichiers à un dépôt](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository?platform=windows)
