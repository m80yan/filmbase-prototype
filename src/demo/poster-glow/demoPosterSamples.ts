/**
 * Demo 只读海报样本：从现有 MOCK 数据挑选，覆盖蓝 / 绿 / 红 / 黑白四类色调。
 */
export type DemoPosterSample = {
  id: string;
  title: string;
  year: number;
  posterUrl: string;
  /** 仅用于说明面板，不参与渲染逻辑 */
  colorHint: 'blue' | 'green' | 'red' | 'mono';
};

export const DEMO_POSTER_SAMPLES: DemoPosterSample[] = [
  {
    id: 'inception',
    title: 'Inception',
    year: 2010,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMjQwNGE0MjctMDA3Yi00MGEyLTkyNTAtMjcxMTYxOWE0ZWRkXkEyXkFqcGc@._V1_FMjpg_UX989_.jpg',
    colorHint: 'blue',
  },
  {
    id: 'matrix',
    title: 'The Matrix',
    year: 1999,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BYjM1YzE0MzMtMDM4Ni00M2M4LWEyYzItNGFjMDkxZTcyNTEyXkEyXkFqcGc@._V1_.jpg',
    colorHint: 'blue',
  },
  {
    id: 'jaws',
    title: 'Jaws',
    year: 1975,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BYjViNDQzNmUtYzkxZi00NTk5LTljMmItYjJlZmZkODIxNjU1XkEyXkFqcGc@._V1_SX300.jpg',
    colorHint: 'blue',
  },
  {
    id: 'alien',
    title: 'Alien',
    year: 1979,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BN2NhMDk2MmEtZDQzOC00MmY5LThhYzAtMDdjZGFjOGZjMjdjXkEyXkFqcGc@._V1_QL75_UX380_CR0,6,380,562_.jpg',
    colorHint: 'green',
  },
  {
    id: 'thing',
    title: 'The Thing',
    year: 1982,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BYTA3NDU5MWEtNTk4Yy00ZDNkLThmZTQtMjU3ZGVhYzAyMzU4XkEyXkFqcGc@._V1_SX300.jpg',
    colorHint: 'green',
  },
  {
    id: 'apocalypse',
    title: 'Apocalypse Now',
    year: 1979,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BZDhiMTljYjYtODc1Yy00MmEwLTg2OTYtYmE1YTRmNDE4MmEwXkEyXkFqcGc@._V1_QL75_UX380_CR0,11,380,562_.jpg',
    colorHint: 'green',
  },
  {
    id: 'madmax',
    title: 'Mad Max: Fury Road',
    year: 2015,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BNTU2ZDkzMzItOWViYi00Yzg1LWJhZjItNjRhMGI1M2U4MGRhXkEyXkFqcGc@._V1_.jpg',
    colorHint: 'red',
  },
  {
    id: 'fightclub',
    title: 'Fight Club',
    year: 1999,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMzgyZThmZDctNjkwYi00YzU1LWFlY2UtYTIzNmIxZTdlZjVhXkEyXkFqcGc@._V1_.jpg',
    colorHint: 'red',
  },
  {
    id: 'darkknight',
    title: 'The Dark Knight',
    year: 2008,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMDQ5MWU2YWUtNTQ4OC00Njk5LWI0NzctMjM4OGZiNmZmNGViXkEyXkFqcGc@._V1_.jpg',
    colorHint: 'red',
  },
  {
    id: 'schindler',
    title: "Schindler's List",
    year: 1993,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMjAzNTg4MzUtNzBjNC00OGE1LWE3YmQtYWNiY2UwYWJlY2YxXkEyXkFqcGc@._V1_.jpg',
    colorHint: 'mono',
  },
  {
    id: 'clockwork',
    title: 'A Clockwork Orange',
    year: 1971,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMTY3MjM1Mzc4N15BMl5BanBnXkFtZTgwODM0NzAxMDE@._V1_SX300.jpg',
    colorHint: 'mono',
  },
  {
    id: 'metropolis',
    title: 'Metropolis',
    year: 1927,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMjhjMGYyMjAtMzJkYy00NzhlLWIwY2MtMWQ2ODIxZDUyOGYyXkEyXkFqcGc@._V1_SX300.jpg',
    colorHint: 'mono',
  },
  {
    id: 'parasite',
    title: 'Parasite',
    year: 2019,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BYjk1Y2U4MjQtY2ZiNS00OWQyLWI3MmYtZWUwNmRjYWRiNWNhXkEyXkFqcGc@._V1_.jpg',
    colorHint: 'mono',
  },
  {
    id: 'godfather',
    title: 'The Godfather',
    year: 1972,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMjg5ZGNmZWMtY2ZmNy00OWFiLThkMjAtMjRlNDYzZDJkNThlXkEyXkFqcGc@._V1_FMjpg_UY2908_.jpg',
    colorHint: 'mono',
  },
  {
    id: 'blade',
    title: 'Blade Runner',
    year: 1982,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BM2E5NWNiYWMtMDY0OS00MmIwLWI2MDctNjA5Y2NmZGJlNjQ4XkEyXkFqcGc@._V1_.jpg',
    colorHint: 'blue',
  },
  {
    id: 'starwars',
    title: 'Star Wars',
    year: 1977,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BOGUwMDk0Y2MtNjBlNi00NmRiLTk2MWYtMGMyMDlhYmI4ZDBjXkEyXkFqcGc@._V1_SX300.jpg',
    colorHint: 'blue',
  },
  {
    id: 'vertigo',
    title: 'Vertigo',
    year: 1958,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BNzEyZTUxMWItMGVhYy00Y2NlLTljYTMtYzBmMzI1YmUyMDBkXkEyXkFqcGc@._V1_QL75_UX380_CR0,13,380,562_.jpg',
    colorHint: 'red',
  },
  {
    id: 'bttf',
    title: 'Back to the Future',
    year: 1985,
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BZmM3ZjE0NzctNjBiOC00MDZmLTgzMTUtNGVlOWFlOTNiZDJiXkEyXkFqcGc@._V1_QL75_UX380_CR0,14,380,562_.jpg',
    colorHint: 'red',
  },
];