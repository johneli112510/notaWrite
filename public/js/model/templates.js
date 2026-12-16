// Starting points. Each one builds a complete score, so picking "SATB with
// piano" gives six staves already bracketed, braced and clefted correctly.

import { makeScore, makePart, makeGroup } from './score.js';

// Timbres the playback engine knows. Keep these names in step with
// INSTRUMENTS in ../audio/playback.js.
export const SOUNDS = ['voice', 'piano', 'organ', 'strings', 'winds', 'brass', 'guitar', 'perc'];

function build(title, spec, bars) {
  const groups = [];
  const parts = [];

  for (const entry of spec) {
    if (entry.group) {
      const group = makeGroup({ label: entry.group.label || '', symbol: entry.group.symbol });
      groups.push(group);
      for (const staff of entry.group.parts) {
        parts.push(makePart({ ...staff, groupId: group.id, measures: bars }));
      }
    } else {
      parts.push(makePart({ ...entry, measures: bars }));
    }
  }

  return makeScore({ title, parts, groups });
}

// A piano is one player on two staves: the brace carries the name, so the
// individual staves stay unlabelled.
const pianoGroup = (label = 'Piano') => ({
  group: {
    label,
    symbol: 'brace',
    parts: [
      { name: '', abbr: '', clef: 'treble', sound: 'piano' },
      { name: '', abbr: '', clef: 'bass', sound: 'piano' },
    ],
  },
});

const satbOpen = {
  group: {
    label: '',
    symbol: 'bracket',
    parts: [
      { name: 'Soprano', abbr: 'S.', clef: 'treble', sound: 'voice' },
      { name: 'Alto', abbr: 'A.', clef: 'treble', sound: 'voice' },
      // Tenors read treble but sound an octave lower - that is the octave clef,
      // not a transposition of the part.
      { name: 'Tenor', abbr: 'T.', clef: 'treble8vb', sound: 'voice' },
      { name: 'Bass', abbr: 'B.', clef: 'bass', sound: 'voice' },
    ],
  },
};

export const TEMPLATES = [
  {
    id: 'solo',
    name: 'Single staff',
    detail: 'One treble staff',
    build: (bars) => build('Untitled', [
      { name: 'Piano', abbr: 'Pno.', clef: 'treble', sound: 'piano' },
    ], bars),
  },
  {
    id: 'piano',
    name: 'Piano',
    detail: 'Grand staff, braced',
    build: (bars) => build('Untitled', [pianoGroup()], bars),
  },
  {
    id: 'lead',
    name: 'Lead sheet',
    detail: 'One melody staff',
    build: (bars) => build('Untitled', [
      { name: 'Voice', abbr: 'Vo.', clef: 'treble', sound: 'voice' },
    ], bars),
  },
  {
    id: 'satb-closed',
    name: 'SATB, closed score',
    detail: 'Two staves, hymn style',
    build: (bars) => build('Untitled', [{
      group: {
        label: '',
        symbol: 'bracket',
        parts: [
          { name: 'Soprano / Alto', abbr: 'S/A', clef: 'treble', sound: 'voice' },
          { name: 'Tenor / Bass', abbr: 'T/B', clef: 'bass', sound: 'voice' },
        ],
      },
    }], bars),
  },
  {
    id: 'satb-open',
    name: 'SATB, open score',
    detail: 'Four vocal staves',
    build: (bars) => build('Untitled', [satbOpen], bars),
  },
  {
    id: 'satb-piano',
    name: 'SATB with accompaniment',
    detail: 'Four voices over a braced piano',
    build: (bars) => build('Untitled', [satbOpen, pianoGroup()], bars),
  },
  {
    id: 'voice-piano',
    name: 'Voice and piano',
    detail: 'Melody over a braced piano',
    build: (bars) => build('Untitled', [
      { name: 'Voice', abbr: 'Vo.', clef: 'treble', sound: 'voice' },
      pianoGroup(),
    ], bars),
  },
  {
    id: 'quartet',
    name: 'String quartet',
    detail: 'Two violins, viola, cello',
    build: (bars) => build('Untitled', [{
      group: {
        label: '',
        symbol: 'bracket',
        parts: [
          { name: 'Violin I', abbr: 'Vln. I', clef: 'treble', sound: 'strings' },
          { name: 'Violin II', abbr: 'Vln. II', clef: 'treble', sound: 'strings' },
          { name: 'Viola', abbr: 'Vla.', clef: 'alto', sound: 'strings' },
          { name: 'Cello', abbr: 'Vc.', clef: 'bass', sound: 'strings' },
        ],
      },
    }], bars),
  },
  {
    id: 'orchestra',
    name: 'Small orchestra',
    detail: 'Winds, brass and strings, bracketed by family',
    build: (bars) => build('Untitled', [
      {
        group: {
          label: 'Woodwinds',
          symbol: 'bracket',
          parts: [
            { name: 'Flute', abbr: 'Fl.', clef: 'treble', sound: 'winds' },
            { name: 'Oboe', abbr: 'Ob.', clef: 'treble', sound: 'winds' },
            // Written in C, sounds a tone lower.
            { name: 'Clarinet in B♭', abbr: 'Cl.', clef: 'treble', sound: 'winds', transpose: -2 },
            { name: 'Bassoon', abbr: 'Bsn.', clef: 'bass', sound: 'winds' },
          ],
        },
      },
      {
        group: {
          label: 'Brass',
          symbol: 'bracket',
          parts: [
            { name: 'Horn in F', abbr: 'Hn.', clef: 'treble', sound: 'brass', transpose: -7 },
            { name: 'Trumpet in B♭', abbr: 'Tpt.', clef: 'treble', sound: 'brass', transpose: -2 },
            { name: 'Trombone', abbr: 'Tbn.', clef: 'tenor', sound: 'brass' },
          ],
        },
      },
      {
        group: {
          label: 'Strings',
          symbol: 'bracket',
          parts: [
            { name: 'Violin I', abbr: 'Vln. I', clef: 'treble', sound: 'strings' },
            { name: 'Violin II', abbr: 'Vln. II', clef: 'treble', sound: 'strings' },
            { name: 'Viola', abbr: 'Vla.', clef: 'alto', sound: 'strings' },
            { name: 'Cello', abbr: 'Vc.', clef: 'bass', sound: 'strings' },
            { name: 'Double Bass', abbr: 'Db.', clef: 'bass', sound: 'strings', transpose: -12 },
          ],
        },
      },
    ], bars),
  },
];

// Instruments offered when adding a staff to a score already in progress.
export const INSTRUMENT_PRESETS = [
  { name: 'Soprano', abbr: 'S.', clef: 'treble', sound: 'voice' },
  { name: 'Alto', abbr: 'A.', clef: 'treble', sound: 'voice' },
  { name: 'Tenor', abbr: 'T.', clef: 'treble8vb', sound: 'voice' },
  { name: 'Bass', abbr: 'B.', clef: 'bass', sound: 'voice' },
  { name: 'Piano', abbr: 'Pno.', clef: 'treble', sound: 'piano' },
  { name: 'Organ', abbr: 'Org.', clef: 'treble', sound: 'organ' },
  { name: 'Guitar', abbr: 'Gtr.', clef: 'treble8vb', sound: 'guitar' },
  { name: 'Flute', abbr: 'Fl.', clef: 'treble', sound: 'winds' },
  { name: 'Oboe', abbr: 'Ob.', clef: 'treble', sound: 'winds' },
  { name: 'Clarinet in B♭', abbr: 'Cl.', clef: 'treble', sound: 'winds', transpose: -2 },
  { name: 'Bassoon', abbr: 'Bsn.', clef: 'bass', sound: 'winds' },
  { name: 'Horn in F', abbr: 'Hn.', clef: 'treble', sound: 'brass', transpose: -7 },
  { name: 'Trumpet in B♭', abbr: 'Tpt.', clef: 'treble', sound: 'brass', transpose: -2 },
  { name: 'Trombone', abbr: 'Tbn.', clef: 'tenor', sound: 'brass' },
  { name: 'Violin', abbr: 'Vln.', clef: 'treble', sound: 'strings' },
  { name: 'Viola', abbr: 'Vla.', clef: 'alto', sound: 'strings' },
  { name: 'Cello', abbr: 'Vc.', clef: 'bass', sound: 'strings' },
  { name: 'Double Bass', abbr: 'Db.', clef: 'bass', sound: 'strings', transpose: -12 },
  { name: 'Percussion', abbr: 'Perc.', clef: 'percussion', sound: 'perc' },
];

export function templateById(id) {
  return TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];
}
