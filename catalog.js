// ==========================================
// CATÁLOGO — mangasGST
// ------------------------------------------
// Campos de cada obra:
//   id        identificador único (sem espaços)
//   title     título exibido
//   author    autor(es)
//   year      ano de lançamento (texto)
//   folder    pasta da obra no bucket do Supabase
//   category  "manga" ou "hq"
//   cover     URL ou caminho da capa (ex.: "covers/berserk.jpg").
//             Se ficar vazio, o site mostra a capa tipográfica.
//   synopsis  sinopse curta
// ==========================================
export const CATALOG = [
  {
  id: "IMORTAL_HULK",
  title: "O Imortal Hulk",
  author: "Al Ewing",
  year: "2018",
  folder: "IMORTAL_HULK",
  category: "hq",
  cover: "",
  synopsis: "Uma nova fase sombria do Hulk, explorando o mistério por trás de sua imortalidade e os horrores que surgem quando a noite chega."
},
  {
  id: "CAVALEIRO_DAS_TREVAS_1",
  title: "Batman: O Cavaleiro das Trevas",
  author: "Frank Miller",
  year: "1986",
  folder: "CAVALEIRO_DAS_TREVAS_1",
  category: "hq",
  cover: "",
  synopsis: "Em uma Gotham City tomada pelo crime, Bruce Wayne retorna à identidade de Batman após anos afastado. Seu retorno desafia a sociedade e coloca em movimento uma nova era de conflitos para o Cavaleiro das Trevas."
  },
  {
  id: "GUERRA_CIVIL_1",
  title: "Guerra Civil",
  author: "Mark Millar",
  year: "2006",
  folder: "GUERRA_CIVIL_1",
  category: "hq",
  cover: "",
  synopsis: "Após um incidente envolvendo super-heróis, o governo propõe uma lei para registrar e controlar aqueles que possuem poderes. A decisão divide os heróis da Marvel em dois lados, colocando antigos aliados em conflito."
},
  {
  id: "SAGA_DA_FENIX_NEGRA",
  title: "X-Men: A saga da Fênix Negra",
  author: "Chris Claremont",
  year: "1980",
  folder: "SAGA_DA_FENIX_NEGRA",
  category: "hq",
  cover: "",
  synopsis: "Jean Grey passa a enfrentar o poder extraordinário da Força Fênix. Enquanto sua força cresce, uma ameaça cósmica coloca em risco não apenas os X-Men, mas todo o universo."
},
  {
  id: "BATMAN_PIADA_MORTAL",
  title: "Batman: A Piada Mortal",
  author: "Alan Moore e Brian Bolland",
  year: "1988",
  folder: "BATMAN_PIADA_MORTAL",
  category: "hq",
  cover: "",
  synopsis: "Uma das histórias mais marcantes do Batman. Após escapar do Asilo Arkham, o Coringa tenta provar que qualquer pessoa pode perder a sanidade diante de um único dia ruim. Batman precisa enfrentar seu maior inimigo em uma história que explora os limites entre justiça, loucura e obsessão."
},
  {
    id: "VAGABOND",
    title: "Vagabond",
    author: "Takehiko Inoue",
    year: "1998",
    cover: "",
    synopsis: "Inspirado na vida do lendário espadachim Miyamoto Musashi, Vagabond acompanha uma jornada de amadurecimento e descoberta.",
    folder: "VAGABOND",
    category: "manga"
  },
  {
    id: "GUERRA_SECRETAS",
    title: "Guerras Secretas",
    author: "Jim Shooter e Mike Zeck",
    year: "1984",
    cover: "",
    synopsis: "Heróis e vilões da Marvel são levados ao Mundo de Batalha, onde conflitos colocam diferentes destinos em jogo.",
    folder: "GUERRAS_SECRETAS",
    category: "hq"
  },
  {
    id: "BATMAN_ABSOLUTO",
    title: "Batman Absoluto",
    author: "Scott Snyder e Nick Dragotta",
    year: "2024",
    cover: "",
    synopsis: "Uma nova interpretação do Cavaleiro das Trevas, em uma realidade diferente do universo tradicional da DC.",
    folder: "BATMAN_ABSOLUTO",
    category: "hq"
  },
  {
    id: "WATCHMEN",
    title: "Watchmen",
    author: "Alan Moore e Dave Gibbons",
    year: "1986",
    cover: "",
    synopsis: "Em um mundo onde super-heróis existem, um assassinato desencadeia uma investigação que revela segredos e conspirações.",
    folder: "WATCHMEN",
    category: "hq"
  },
  {
    id: "THE_AMAZING_SPIDERMAN",
    title: "The Amazing Spider-Man",
    author: "Stan Lee e outros",
    year: "1963",
    cover: "",
    synopsis: "Peter Parker enfrenta desafios pessoais enquanto protege Nova York como o Homem-Aranha.",
    folder: "THE_AMAZING_SPIDERMAN",
    category: "hq"
  },
  {
    id: "INVENCIVEL",
    title: "Invencível",
    author: "Robert Kirkman",
    year: "2003",
    cover: "",
    synopsis: "Mark Grayson tenta equilibrar sua vida comum com as responsabilidades de ser um super-herói.",
    folder: "INVENCIVEL",
    category: "hq"
  },
  {
    id: "BERSERK",
    title: "Berserk",
    author: "Kentaro Miura",
    year: "1989",
    cover: "",
    synopsis: "A jornada de Guts em um mundo marcado por conflitos, mistérios e forças sobrenaturais.",
    folder: "BERSERK",
    category: "manga"
  },
  {
    id: "NANA",
    title: "NANA",
    author: "Ai Yazawa",
    year: "2000",
    cover: "",
    synopsis: "Duas jovens chamadas Nana se encontram em Tóquio e têm suas vidas conectadas pela música, amizade e escolhas pessoais.",
    folder: "NANA",
    category: "manga"
  },
  
  {
    id: "CRISES_NAS_INFINITAS_TERRAS",
    title: "Crise nas Infinitas Terras",
    author: "Marv Wolfman",
    year: "1985",
    folder: "CRISES_NAS_INFINITAS_TERRAS",
    category: "hq",
    cover: "",
    synopsis: "Um dos maiores eventos da DC Comics. Uma crise de proporções cósmicas ameaça o multiverso, reunindo heróis de diferentes terras em uma batalha decisiva."
  },
  {
    id: "SUPERMAN_QUATRO_ESTACOES",
    title: "Superman: As Quatro Estações",
    author: "Jeph Loeb",
    year: "1998",
    folder: "SUPERMAN_QUATRO_ESTACOES",
    category: "hq",
    cover: "",
    synopsis: "Uma releitura sensível da trajetória de Clark Kent, acompanhando sua jornada como Superman ao longo das quatro estações do ano."
  }
  
];
