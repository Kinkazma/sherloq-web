import {AI_DETECTOR_GROUP,AI_DETECTOR_TOOLS,AI_DETECTOR_OPERATION} from './ai-detector-tools.js?v=0.38.0';
import {EXTENSION_TOOLS} from './extension-tools.js?v=0.38.0';
export const toolGroups = [
  {
    "en": "General",
    "fr": "Général",
    "items": [
      {
        "en": "Original Image",
        "fr": "Image originale",
        "id": "original"
      },
      {
        "en": "File Digest",
        "fr": "Empreintes du fichier",
        "id": "file.digest"
      },
      {
        "en": "Hex Editor",
        "fr": "Éditeur hexadécimal",
        "id": "file.hex"
      },
      {
        "en": "Similarity Search",
        "fr": "Recherche d’images similaires",
        "id": "file.similarity"
      }
    ]
  },
  {
    "en": "Metadata",
    "fr": "Métadonnées",
    "items": [
      {
        "en": "Header Structure",
        "fr": "Structure du fichier",
        "id": "metadata.structure"
      },
      {
        "en": "EXIF Full Dump",
        "fr": "EXIF — Métadonnées complètes",
        "id": "metadata.exiftool"
      },
      {
        "en": "Thumbnail Analysis",
        "fr": "Analyse de la miniature",
        "id": "metadata.thumbnail"
      },
      {
        "en": "Geolocation data",
        "fr": "Géolocalisation",
        "id": "metadata.location"
      },
      {
        "en": "C2PA Validation",
        "newFeature": "red",
        "fr": "C2PA — Validation de provenance",
        "id": "metadata.c2pa"
      }
    ]
  },
  {
    "en": "Inspection",
    "fr": "Inspection",
    "items": [
      {
        "en": "Enhancing Magnifier",
        "fr": "Loupe améliorée",
        "id": "inspection.magnifier"
      },
      {
        "en": "Channel Histogram",
        "fr": "Histogramme des canaux",
        "id": "inspection.histogram"
      },
      {
        "en": "Global Adjustments",
        "fr": "Réglages globaux",
        "id": "inspection.adjust"
      },
      {
        "en": "SHERLOQ Equalization",
        "fr": "Égalisation SHERLOQ",
        "newFeature": "red",
        "id": "inspection.sherloq7c"
      },
      {
        "en": "Reference Comparison",
        "fr": "Comparaison avec une référence",
        "id": "comparison.image"
      },
      {
        "en": "Complete Automatic Analysis",
        "newFeature": "blue",
        "fr": "Analyse automatique complète",
        "id": "analysis.complete"
      }
    ]
  },
  {
    "en": "Detail",
    "fr": "Détails",
    "items": [
      {
        "en": "Luminance Gradient",
        "fr": "Gradient de luminance",
        "id": "detail.gradient"
      },
      {
        "en": "Echo Edge Filter",
        "fr": "Filtre d’écho des contours",
        "id": "detail.echo"
      },
      {
        "en": "Wavelet Threshold",
        "fr": "Seuillage par ondelettes",
        "id": "detail.wavelets"
      },
      {
        "en": "Frequency Split",
        "fr": "Séparation des fréquences",
        "id": "detail.frequency"
      }
    ]
  },
  {
    "en": "Colors",
    "fr": "Couleurs",
    "items": [
      {
        "en": "RGB/HSV Plots",
        "fr": "RGB/HSV — Nuages de points",
        "id": "colors.plots"
      },
      {
        "en": "Space Conversion",
        "fr": "Conversion d’espace colorimétrique",
        "id": "colors.space"
      },
      {
        "en": "PCA Projection",
        "fr": "PCA — Analyse en composantes principales",
        "id": "colors.pca"
      },
      {
        "en": "Pixel Statistics",
        "fr": "Statistiques des pixels",
        "id": "colors.stats"
      }
    ]
  },
  {
    "en": "Noise",
    "fr": "Bruit",
    "items": [
      {
        "en": "Signal Separation",
        "fr": "Séparation du signal",
        "id": "noise.separation"
      },
      {
        "en": "Min/Max Deviation",
        "fr": "Écarts minimum et maximum",
        "id": "noise.minmax"
      },
      {
        "en": "Bit Plane Values",
        "fr": "Plans de bits",
        "id": "noise.planes"
      },
      {
        "en": "Last Bit Analysis",
        "fr": "Analyse du dernier bit",
        "id": "ela.bitrate",
        "experimental": true,
        "newFeature": "yellow"
      },
      {
        "en": "Wavelet Blocking",
        "fr": "Bruit par ondelettes et blocs",
        "id": "noise.blocking"
      },
      {
        "en": "PRNU Identification",
        "fr": "PRNU — Identification du capteur",
        "id": "noise.prnu"
      },
      {
        "en": "Noisesniffer",
        "newFeature": "red",
        "fr": "Noisesniffer",
        "id": "noise.noisesniffer"
      },
      {
        "en": "Splicebuster",
        "newFeature": "red",
        "fr": "Splicebuster",
        "id": "m2.splicebuster"
      }
    ]
  },
  {
    "en": "JPEG",
    "fr": "JPEG",
    "items": [
      {
        "en": "Quality Estimation",
        "fr": "Estimation de la qualité JPEG",
        "id": "jpeg.quality"
      },
      {
        "en": "Error Level Analysis",
        "fr": "ELA — Analyse du niveau d’erreur",
        "id": "ela.classic"
      },
      {
        "en": "Multiple Compression",
        "newFeature": "red",
        "fr": "Compressions multiples",
        "id": "jpeg.multiple"
      },
      {
        "en": "JPEG Ghost Maps",
        "fr": "JPEG — Cartes fantômes",
        "id": "jpeg.ghosts"
      },
      {
        "en": "ZERO JPEG Grids",
        "newFeature": "red",
        "fr": "ZERO — Grilles JPEG",
        "id": "jpeg.zero"
      }
    ]
  },
  {
    "en": "Tampering",
    "fr": "Retouches",
    "items": [
      {
        "en": "Contrast Enhancement",
        "fr": "Modification du contraste",
        "id": "tampering.contrast"
      },
      {
        "en": "Copy-Move Forgery",
        "newFeature": "red",
        "fr": "Détection de clones",
        "id": "tampering.copyMove.sparse"
      },
      {
        "en": "Noiseprint",
        "fr": "Noiseprint",
        "id": "composite"
      },
      {
        "en": "Image Resampling",
        "fr": "Rééchantillonnage de l’image",
        "id": "tampering.resampling"
      },
      {
        "en": "Adaptive CFA",
        "newFeature": "red",
        "fr": "CFA — Analyse adaptative de la mosaïque",
        "id": "m2.cfa"
      },
      {
        "en": "Automatic Clone Search",
        "newFeature": "green",
        "fr": "Recherche automatique de clones",
        "id": "analysis.clones"
      }
    ]
  },
  {
    "en": "AI Solutions",
    "fr": "Intelligence artificielle",
    "items": [
      {
        "en": "DinoLizer",
        "fr": "DinoLizer",
        "newFeature": "red",
        "id": "m2.dinolizer"
      },
      {
        "en": "DinoLizer Mini",
        "fr": "DinoLizer Mini",
        "newFeature": "red",
        "id": "m2.dinolizer-mini"
      },
      {
        "en": "TruFor",
        "newFeature": "red",
        "fr": "TruFor",
        "id": "m2.trufor-v3"
      },
      {
        "en": "TruFor Mini 2P",
        "newFeature": "red",
        "fr": "TruFor Mini 2P",
        "id": "m2.trufor-mini2p"
      },
      {
        "en": "TruFor (Original)",
        "fr": "TruFor (Original)",
        "id": "m2.trufor"
      },
      {
        "en": "TruFor Mini (V1)",
        "fr": "TruFor Mini (V1)",
        "id": "m2.trufor-mini"
      },
      {
        "en": "RITA",
        "newFeature": "yellow",
        "fr": "RITA",
        "id": "m2.rita"
      },
      {
        "en": "CAT-Net v2",
        "newFeature": "red",
        "fr": "CAT-Net v2",
        "id": "m2.catnet"
      },
      {
        "en": "SAFIRE",
        "newFeature": "red",
        "fr": "SAFIRE",
        "id": "ai.sources.safire"
      },
      {
        "en": "FOCAL",
        "newFeature": "red",
        "fr": "FOCAL",
        "id": "ai.localization.focal"
      },
      {
        "en": "AdaIFL",
        "newFeature": "red",
        "fr": "AdaIFL",
        "id": "ai.localization.adaifl"
      },
      {
        "en": "AI Clone Detection",
        "newFeature": "green",
        "fr": "Détection de clones par IA",
        "id": "ai.clones.d2prl"
      }
    ]
  },
  {
    "en": "Various",
    "fr": "Divers",
    "items": [
      {
        "en": "OCR — Text Recognition",
        "fr": "OCR — Reconnaissance de texte",
        "newFeature": "red",
        "id": "various.ocr"
      },
      {
        "en": "Median Filtering",
        "fr": "Filtrage médian",
        "id": "various.median"
      },
      {
        "en": "Illuminant Map",
        "newFeature": "red",
        "fr": "Carte de l’illuminant",
        "id": "various.illuminant"
      },
      {
        "en": "Dead/Hot Pixels",
        "newFeature": "red",
        "fr": "Pixels morts ou chauds",
        "id": "pixels.defects"
      },
      {
        "en": "Stereogram Decoder",
        "fr": "Décodage de stéréogramme",
        "id": "various.stereogram"
      }
    ]
  }
];

toolGroups.splice(toolGroups.findIndex(group=>group.en==='AI Solutions')+1,0,{...AI_DETECTOR_GROUP,items:[]});
for(const tool of EXTENSION_TOOLS)toolGroups.find(group=>group.en===tool.group).items.push({...tool});
for(const tool of AI_DETECTOR_TOOLS.filter(tool=>tool.operation===AI_DETECTOR_OPERATION))toolGroups.find(group=>group.en===AI_DETECTOR_GROUP.en).items.push({...tool});
const detectorOrder=new Map(AI_DETECTOR_TOOLS.map((tool,index)=>[tool.id,index]));
toolGroups.find(group=>group.en===AI_DETECTOR_GROUP.en).items.sort((a,b)=>(detectorOrder.get(a.id)??Infinity)-(detectorOrder.get(b.id)??Infinity));
