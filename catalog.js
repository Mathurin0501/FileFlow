globalThis.FileFlowCatalog = [
  {
    "id": "pdf",
    "title": "PDF",
    "options": [
      [
        "pdf-merge",
        "Fusionner plusieurs PDF",
        "Réunis plusieurs documents dans l’ordre de ton choix."
      ],
      [
        "pdf-split",
        "Diviser un PDF",
        "Sépare un document en plusieurs fichiers selon les pages choisies."
      ],
      [
        "pdf-order",
        "Organiser les pages",
        "Déplace, supprime ou fais pivoter des pages avant l’export."
      ],
      [
        "pdf-compress",
        "Réduire le poids d’un PDF",
        "Choisis un compromis entre qualité des pages et taille du fichier."
      ],
      [
        "pdf-to-images",
        "Convertir un PDF en images",
        "Enregistre les pages choisies en PNG ou JPEG."
      ],
      [
        "images-to-pdf",
        "Créer un PDF à partir d’images",
        "Assemble des scans ou des photos dans un document."
      ],
      [
        "pdf-ocr",
        "Rendre le texte d’un scan sélectionnable",
        "Reconnais le texte d’un document numérisé avec l’OCR."
      ],
      [
        "pdf-watermark",
        "Ajouter un filigrane ou des numéros",
        "Personnalise le texte et sa position sur les pages."
      ]
    ]
  },
  {
    "id": "images",
    "title": "Images et photos",
    "options": [
      [
        "image-convert",
        "Convertir en JPEG, PNG ou WebP",
        "Choisis le format de sortie de tes images.",
        true
      ],
      [
        "image-resize",
        "Redimensionner des images",
        "Limite les dimensions en conservant les proportions.",
        true
      ],
      [
        "image-compress",
        "Régler la qualité JPEG ou WebP",
        "Choisis le niveau de compression avant le téléchargement.",
        true
      ],
      [
        "image-crop",
        "Recadrer une image",
        "Découpe une zone libre ou utilise un ratio comme 1:1 ou 16:9."
      ],
      [
        "image-transform",
        "Pivoter ou retourner une image",
        "Corrige l’orientation ou applique un effet miroir."
      ],
      [
        "image-advanced",
        "Convertir des formats photo supplémentaires",
        "Ajoute des formats comme HEIC, TIFF ou AVIF selon la compatibilité."
      ],
      [
        "image-icon",
        "Fabriquer des icônes",
        "Génère plusieurs tailles pour un site web ou une application."
      ],
      [
        "image-collage",
        "Assembler plusieurs images",
        "Crée une planche ou une grille à télécharger."
      ]
    ]
  },
  {
    "id": "archives",
    "title": "Archives et fichiers",
    "options": [
      [
        "zip-store",
        "Regrouper des fichiers en ZIP",
        "Crée une archive ZIP sans compression.",
        true
      ],
      [
        "zip-compress",
        "Créer un ZIP compressé",
        "Réduis le poids des fichiers lorsque leur format s’y prête."
      ],
      [
        "zip-preview",
        "Parcourir et extraire un ZIP",
        "Choisis les éléments à télécharger sans tout décompresser sur ton appareil."
      ],
      [
        "archive-open",
        "Ouvrir des archives 7z, TAR ou GZ",
        "Ajoute des formats d’archives courants à l’outil d’extraction."
      ],
      [
        "archive-tree",
        "Archiver un dossier complet",
        "Conserve sa structure avec les sous-dossiers."
      ],
      [
        "archive-encrypt",
        "Protéger une archive par mot de passe",
        "Crée une archive chiffrée avec un mot de passe choisi."
      ],
      [
        "file-rename",
        "Renommer plusieurs fichiers",
        "Applique un modèle, une numérotation ou un remplacement de texte."
      ]
    ]
  },
  {
    "id": "data",
    "title": "Documents et données",
    "options": [
      [
        "data-convert",
        "Convertir CSV et JSON",
        "Passe d’un tableau à un fichier structuré et inversement."
      ],
      [
        "data-clean",
        "Nettoyer un tableau CSV",
        "Retire les doublons, les lignes vides ou les colonnes inutiles."
      ],
      [
        "data-format",
        "Mettre en forme du JSON",
        "Vérifie la structure et indente le contenu pour mieux le lire."
      ],
      [
        "data-columns",
        "Exporter un tableau Excel en CSV",
        "Choisis la feuille à convertir depuis ton classeur."
      ],
      [
        "doc-preview",
        "Prévisualiser un document Office",
        "Lis les pages ou les feuilles prises en charge avant une conversion."
      ],
      [
        "doc-plain",
        "Extraire le texte d’un document",
        "Récupère le texte lisible dans un fichier TXT."
      ],
      [
        "doc-compare",
        "Comparer deux fichiers texte",
        "Repère les lignes ajoutées, modifiées ou supprimées."
      ]
    ]
  },
  {
    "id": "media",
    "title": "Audio et vidéo",
    "options": [
      [
        "audio-convert",
        "Convertir un fichier audio",
        "Choisis un format de sortie selon les formats pris en charge."
      ],
      [
        "audio-cut",
        "Couper un enregistrement audio",
        "Garde uniquement le passage que tu as sélectionné."
      ],
      [
        "video-audio",
        "Extraire le son d’une vidéo",
        "Crée un fichier audio séparé à partir de la piste sonore."
      ],
      [
        "video-cut",
        "Couper le début ou la fin d’une vidéo",
        "Définis le passage à conserver sur une ligne de temps."
      ],
      [
        "video-compress",
        "Réduire le poids d’une vidéo",
        "Ajuste la résolution ou la qualité avant l’export."
      ],
      [
        "video-still",
        "Enregistrer une image d’une vidéo",
        "Choisis une image précise et télécharge-la."
      ]
    ]
  },
  {
    "id": "privacy",
    "title": "Confidentialité et vérification",
    "options": [
      [
        "privacy-meta",
        "Retirer les métadonnées des photos",
        "Supprime les données intégrées comme la localisation GPS."
      ],
      [
        "privacy-view",
        "Afficher les informations d’un fichier",
        "Consulte sa taille, son format et ses métadonnées disponibles."
      ],
      [
        "privacy-fingerprint",
        "Calculer et comparer des empreintes SHA-256",
        "Vérifie si deux fichiers ont le même contenu binaire."
      ],
      [
        "privacy-format",
        "Vérifier le format réel d’un fichier",
        "Compare sa signature de format avec l’extension affichée."
      ],
      [
        "privacy-redact",
        "Masquer définitivement des informations dans un PDF",
        "Retire le texte ou l’image des zones sélectionnées avant de partager le document."
      ],
      [
        "privacy-clear",
        "Effacer les fichiers en un clic",
        "Vide les listes de travail et supprime leurs aperçus locaux."
      ]
    ]
  },
  {
    "id": "workflow",
    "title": "Organisation et accessibilité",
    "options": [
      [
        "workflow-batch",
        "Traiter plusieurs images en une fois",
        "Applique le même réglage à plusieurs images.",
        true
      ],
      [
        "workflow-offline",
        "Utiliser FileFlow sans connexion",
        "Garde les outils accessibles une fois le site chargé ou installé."
      ],
      [
        "workflow-install",
        "Installer FileFlow sur ton appareil",
        "Ajoute l’application à l’écran d’accueil ou au bureau."
      ],
      [
        "workflow-presets",
        "Sauvegarder tes réglages préférés",
        "Réutilise un format, une taille et une qualité d’export."
      ],
      [
        "workflow-queue",
        "Suivre et annuler les traitements",
        "Consulte les étapes et arrête une opération en cours."
      ],
      [
        "workflow-chain",
        "Enchaîner plusieurs outils sur un fichier",
        "Par exemple, redimensionne une image puis ajoute-la à un ZIP."
      ],
      [
        "workflow-accessible",
        "Choisir un thème à fort contraste",
        "Adapte l’affichage à tes préférences de lisibilité."
      ]
    ]
  }
];
