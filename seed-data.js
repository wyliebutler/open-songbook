// Starter configuration & optional public-domain / acoustic jam sample songs for Open Songbook.
// SEED_MEMBERS is intentionally empty so a fresh install launches the 60-second First-Run Setup Wizard.
// Starter songs are marked is_sample=1 so admins can clear all samples in 1 click anytime.

const BRAND_CONFIG = {
  appSlug: 'open-songbook',
  defaultBandName: 'Open Songbook',
  sessionCookieName: 'opensongbook_session'
};

const SEED_MEMBERS = [];

const SEED_SONGS = [
  {
    id: 'sample-will-the-circle',
    title: 'Will the Circle Be Unbroken',
    artist: 'Traditional Folk / Gospel',
    original_key: 'G',
    capo: 2,
    tempo: 124,
    time_sig: '4/4',
    genre: 'Folk / Country',
    tags: ['Traditional', 'Harmony', 'Closer'],
    content: `[Intro]
[ch]G[/ch]    [ch]G7[/ch]    [ch]C[/ch]    [ch]G[/ch]
[ch]G[/ch]    [ch]Em[/ch]    [ch]D7[/ch]   [ch]G[/ch]

[Verse 1]
         [ch]G[/ch]                        [ch]G7[/ch]
I was standing by my window
         [ch]C[/ch]                     [ch]G[/ch]
On one cold and cloudy day
         [ch]G[/ch]                   [ch]Em[/ch]
When I saw that hearse come rolling
         [ch]G[/ch]        [ch]D7[/ch]          [ch]G[/ch]
For to carry my mother away

[Chorus]
         [ch]G[/ch]                        [ch]G7[/ch]
Will the circle be unbroken
         [ch]C[/ch]                     [ch]G[/ch]
By and by, Lord, by and by
           [ch]G[/ch]                  [ch]Em[/ch]
There's a better home a-waiting
         [ch]G[/ch]        [ch]D7[/ch]          [ch]G[/ch]
In the sky, Lord, in the sky

[Instrumental Break]
[ch]G[/ch]    [ch]G7[/ch]    [ch]C[/ch]    [ch]G[/ch]
[ch]G[/ch]    [ch]Em[/ch]    [ch]D7[/ch]   [ch]G[/ch]`
  },
  {
    id: 'sample-wayfaring-stranger',
    title: 'Wayfaring Stranger',
    artist: 'Traditional Folk / Americana',
    original_key: 'Am',
    capo: 0,
    tempo: 88,
    time_sig: '4/4',
    genre: 'Americana',
    tags: ['Traditional', 'Minor Key', 'Fingerstyle'],
    content: `[Intro]
[ch]Am[/ch]    [ch]Dm[/ch]    [ch]Am[/ch]    [ch]E7[/ch]    [ch]Am[/ch]

[Verse 1]
              [ch]Am[/ch]
I am a poor wayfaring stranger
              [ch]Dm[/ch]               [ch]Am[/ch]
Traveling through this world of woe
                 [ch]Am[/ch]
Yet there's no sickness, toil, nor danger
            [ch]Dm[/ch]      [ch]E7[/ch]     [ch]Am[/ch]
In that bright land to which I go

[Chorus]
             [ch]F[/ch]                [ch]C[/ch]
I'm going there to see my father
             [ch]F[/ch]               [ch]E7[/ch]
I'm going there no more to roam
             [ch]Am[/ch]
I'm only going over Jordan
             [ch]Dm[/ch]     [ch]E7[/ch]      [ch]Am[/ch]
I'm only going over home`
  },
  {
    id: 'sample-morning-coastline-waltz',
    title: 'Morning Coastline Waltz',
    artist: 'Acoustic Fingerpicking Study (3/4)',
    original_key: 'G',
    capo: 0,
    tempo: 108,
    time_sig: '3/4',
    genre: 'Acoustic Waltz',
    tags: ['Waltz', 'Fingerpicking', 'Singalong'],
    content: `[Intro]
[ch]G[/ch]   [ch]C[/ch]   [ch]D7[/ch]   [ch]G[/ch]

[tab]
e|-------3-------0-------2-------3---|
B|-----0---0---1---1---1---1---0---0-|
G|---0-------0-------2-------0-------|
D|-------------------0---------------|
A|-----------3-----------------------|
E|-3-------------------------3-------|
[/tab]

[Verse 1]
[ch]G[/ch]                         [ch]C[/ch]          [ch]G[/ch]
Down by the water at break of the day
[ch]G[/ch]                              [ch]A7[/ch]         [ch]D7[/ch]
Watching the sailboats drift out on the bay
[ch]G[/ch]                           [ch]C[/ch]            [ch]G[/ch]
Lanterns still glowing out over the pier
[ch]G[/ch]            [ch]D7[/ch]                     [ch]G[/ch]
Singing the songs that we hold ever dear

[Chorus]
[ch]C[/ch]                         [ch]G[/ch]
Carry me back where the sea breezes blow
[ch]G[/ch]                         [ch]Am[/ch]         [ch]D7[/ch]
Coffee on stovetops and warmth down below
[ch]G[/ch]                          [ch]C[/ch]          [ch]Em[/ch]
Friends round the table til light of the day
[ch]G[/ch]           [ch]D7[/ch]                    [ch]G[/ch]
Trading old verses and drifting away`
  },
  {
    id: 'sample-southbound-highway',
    title: 'Southbound Highway (I-V-vi-IV Jam)',
    artist: 'Band Warmup / Country Rock',
    original_key: 'A',
    capo: 2,
    tempo: 116,
    time_sig: '4/4',
    genre: 'Country Rock',
    tags: ['Warmup', 'Capo 2', 'Acoustic'],
    content: `[Notes]
Capo 2nd fret (Shapes in G -> Concert Key A for Bass & Keys!)

[Intro]
[ch]G[/ch]    [ch]D[/ch]    [ch]Em[/ch]    [ch]C[/ch]
[ch]G[/ch]    [ch]D[/ch]    [ch]C[/ch]     [ch]C[/ch]

[Verse]
[ch]G[/ch]                         [ch]D[/ch]
Headed down the highway in evening light
[ch]Em[/ch]                        [ch]C[/ch]
Six strings ringing in the desert night
[ch]G[/ch]                         [ch]D[/ch]
Pick up the beat when the chorus rolls
[ch]C[/ch]                         [ch]Cadd9[/ch]
Good friends singing from the heart and soul

[Chorus]
[ch]G[/ch]                         [ch]D[/ch]
Roll on easy down the river road
[ch]Em[/ch]                        [ch]C[/ch]
Share the music and share the load
[ch]G[/ch]                         [ch]D[/ch]
Every chorus raising spirits high
[ch]C[/ch]                         [ch]D[/ch]          [ch]G[/ch]
Underneath a wide and starry sky`
  }
];

const SEED_SETLISTS = [
  {
    id: 'setlist-sample-acoustic-night',
    name: 'Friday Night Acoustic — Set 1 (Sample)',
    owner_id: 'band',
    is_shared: 1,
    gig_date: '',
    notes: 'Sample shared setlist — tap Launch Setlist for Stage Mode with swipe or Bluetooth foot-pedal navigation.',
    song_ids: [
      'sample-southbound-highway',
      'sample-morning-coastline-waltz',
      'sample-wayfaring-stranger',
      'sample-will-the-circle'
    ]
  }
];

module.exports = { BRAND_CONFIG, SEED_MEMBERS, SEED_SONGS, SEED_SETLISTS };
