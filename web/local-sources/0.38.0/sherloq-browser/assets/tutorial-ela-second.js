export const secondElaLesson = {
  automaticSetup: true,
  source: { width: 4988, height: 3325, name: '_dsc1809_081023 copie.jpg',
    edited: 'lion-edited.jpg', original: 'lion-original.jpg' },
  settings: { quality: 95, scale: 50, contrast: 77, linear: true, equalization: 'histogram' },
  regions: [
    { frame: [3120, 1330, 4650, 2380], annotations: [
      { bounds: [3400, 1490, 4370, 2260], map: 'back', jpeg: 'backJpeg', before: 'backJpeg', witness: true },
    ] },
    { frame: [110, 780, 1030, 1600], annotations: [
      { bounds: [210, 850, 930, 1510], map: 'boundary', jpeg: 'boundaryJpeg', before: 'backgroundBefore' },
    ] },
    { frame: [505, 2345, 982, 2655], annotations: [
      { bounds: [522, 2504, 651, 2587], map: 'gridReference', jpeg: 'gridReferencePhoto', before: 'gridReferencePhoto', witness: true, above: false },
      { bounds: [697, 2465, 825, 2549], map: 'gridEdited', jpeg: 'gridEditedPhoto', before: 'gridEditedPhoto' },
    ] },
  ],
  copy: {
    fr: {
      title: 'Éclairage, retouche et grille',
      focus: 'Examiner le dos du lion',
      steps: [
        ['Réglages de l’ELA', 'Suivez la souris pendant le réglage de l’outil et le lancement de l’analyse.'],
        ['La carte ELA entière', 'Voyez cette image retouchée grossièrement. La carte ELA présente des zones claires et sombres. Comparez-les à la photo en maintenant O. Regardez d’abord le dos du lion.'],
        ['L’éclairage sur le dos du lion', 'Sur le dos du lion, la luminosité de la carte varie avec la lumière naturelle. Maintenez O pour retrouver les mêmes taches de lumière et d’ombre sur le pelage.'],
        ['Une démarcation peu visible dans la photo', 'L’éclairage varie peu dans cette zone de la photo. Sur la carte ELA, la luminosité change de part et d’autre d’une démarcation. C’est un indice de retouche dans cet exemple. Maintenez O pour voir à quel point cette démarcation est discrète dans le JPEG analysé.'],
        ['Une grille de petits carrés sombres', 'À gauche, les carrés sombres servent de témoin hors retouche. À droite, dans la zone retouchée, le grain est plus blanc et l’erreur plus dispersée. La grille s’y distingue moins bien. Maintenez O pour comparer le fond, qui change peu d’un cadre à l’autre dans le JPEG analysé.'],
      ],
      before: [
        'Les taches claires et les ombres sont déjà présentes sur le dos dans la photo d’origine. Elles suivent l’éclairage du pelage.',
        'Regardez le fond dans la photo d’origine. Maintenez O pour revoir, au même cadrage, la démarcation qui ressort sur la carte ELA.',
        'Observez le fond dans les deux cadres. Maintenez O pour comparer la visibilité de la grille sur la carte ELA au même cadrage.',
      ],
      guides: {
        back: ['Dos du lion', 'Les variations suivent les taches de lumière.'],
        backJpeg: ['Le même pelage', 'Repérez les taches de lumière et les ombres.'],
        boundary: ['Démarcation dans l’ELA', 'La luminosité change de part et d’autre.'],
        boundaryJpeg: ['Le fond dans le JPEG', 'La démarcation est beaucoup moins visible.'],
        backgroundBefore: ['Le fond avant retouche', 'Comparez cette zone avec la carte ELA.'],
        gridReference: ['Hors retouche', 'Prenez les carrés sombres de cette grille comme repère.'],
        gridEdited: ['Dans la zone retouchée', 'Le grain est plus blanc et plus diffus. La grille est moins lisible.'],
        gridReferencePhoto: ['Le fond à gauche', 'Ce cadre sert de témoin.'],
        gridEditedPhoto: ['Le fond à droite', 'Comparez sa texture avec celle du cadre de gauche.'],
      },
    },
    en: {
      title: 'Lighting, retouching, and the grid',
      focus: 'Inspect the lion’s back',
      steps: [
        ['ELA settings', 'Follow the pointer as it adjusts the settings and starts the analysis.'],
        ['The whole ELA map', 'Look at this roughly edited photograph. The ELA map has bright and dark areas. Hold O to compare them with the photograph. Start with the lion’s back.'],
        ['Light on the lion’s back', 'On the lion’s back, the brightness of the map follows the natural light. Hold O to find the same patches of light and shade on the fur.'],
        ['A boundary barely visible in the photograph', 'The lighting changes little in this part of the photograph. On the ELA map, the brightness changes across a boundary. In this example, it is a clue to an edit. Hold O to see how faint the boundary is in the analyzed JPEG.'],
        ['A grid of small dark squares', 'On the left, the dark squares are a reference outside the edit. On the right, inside the edit, the grain is whiter and the error more spread out. The grid is harder to see there. Hold O to compare the background, which changes little between the boxes in the analyzed JPEG.'],
      ],
      before: [
        'The patches of light and shade are already present on the lion’s back in the unedited photograph. They follow the light on the fur.',
        'Look at the background in the unedited photograph. Hold O to see the boundary that stands out in the ELA map at the same framing.',
        'Look at the background in the two boxes. Hold O to compare how visible the grid is in the ELA map at the same framing.',
      ],
      guides: {
        back: ['Lion’s back', 'The changes follow the patches of light.'],
        backJpeg: ['The same fur', 'Look for the patches of light and shade.'],
        boundary: ['Boundary on the map', 'The brightness changes across it.'],
        boundaryJpeg: ['Background in the JPEG', 'The boundary is much harder to see.'],
        backgroundBefore: ['The background before editing', 'Compare this area with the ELA map.'],
        gridReference: ['Outside the edit', 'Use the dark squares in this grid as a reference.'],
        gridEdited: ['Inside the edit', 'The grain is whiter and more diffuse. The grid is harder to see.'],
        gridReferencePhoto: ['Background on the left', 'Use this box as a reference.'],
        gridEditedPhoto: ['Background on the right', 'Compare its texture with the box on the left.'],
      },
    },
  },
};
