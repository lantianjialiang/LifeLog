import { useId } from "react";

const pentagon = {
  rim: "M94 9Q100 4 106 9L190 73Q196 77 194 84L163 189Q161 196 154 196H46Q39 196 37 189L6 84Q4 77 10 73Z",
  face: "M96 24Q100 21 104 24L176 78Q181 81 179 87L152 177Q151 182 146 182H54Q49 182 48 177L21 87Q19 81 24 78Z",
  line: "M100 34L168 85L143 171H57L32 85Z",
  arc: "M51 83Q100 39 149 83",
};

const hexagon = {
  rim: "M96 3Q100 1 104 3L181 47Q186 50 186 55V145Q186 150 181 153L104 197Q100 199 96 197L19 153Q14 150 14 145V55Q14 50 19 47Z",
  face: "M97 18Q100 16 103 18L169 56Q173 58 173 62V138Q173 142 169 144L103 182Q100 184 97 182L31 144Q27 142 27 138V62Q27 58 31 56Z",
  line: "M100 28L162 64V136L100 172L38 136V64Z",
  arc: "M55 67Q100 38 145 67",
};

const octagon = {
  rim: "M62 6H138Q142 6 145 9L191 55Q194 58 194 62V138Q194 142 191 145L145 191Q142 194 138 194H62Q58 194 55 191L9 145Q6 142 6 138V62Q6 58 9 55L55 9Q58 6 62 6Z",
  face: "M65 21H135L179 65V135L135 179H65L21 135V65Z",
  line: "M70 32H130L168 70V130L130 168H70L32 130V70Z",
  arc: "M49 80Q100 25 151 80",
};

const shield = {
  rim: "M97 4Q100 3 103 4L181 24Q188 26 188 33L184 124Q184 129 180 132L105 194Q100 198 95 194L20 132Q16 129 16 124L12 33Q12 26 19 24Z",
  face: "M98 19Q100 18 102 19L170 36Q174 37 174 42L170 119Q170 122 167 124L103 179Q100 182 97 179L33 124Q30 122 30 119L26 42Q26 37 30 36Z",
  line: "M100 30L164 46L161 119L100 170L39 119L36 46Z",
  arc: "M55 68Q100 35 145 68",
};

const medallion = {
  rim: "M100 4A96 96 0 1 1 100 196A96 96 0 1 1 100 4Z",
  face: "M100 19A81 81 0 1 1 100 181A81 81 0 1 1 100 19Z",
  line: "M100 28A72 72 0 1 1 100 172A72 72 0 1 1 100 28Z",
  arc: "M47 82Q100 21 153 82",
};

const rosette = {
  rim: "M100 4Q120 4 131 25Q154 18 169 32Q183 47 176 69Q196 81 196 100Q196 119 176 131Q183 153 169 168Q154 182 131 175Q120 196 100 196Q80 196 69 175Q46 182 31 168Q17 153 24 131Q4 119 4 100Q4 81 24 69Q17 47 31 32Q46 18 69 25Q80 4 100 4Z",
  face: "M100 20Q117 20 125 42Q148 31 159 43Q171 54 159 77Q181 84 181 100Q181 116 159 123Q171 146 159 157Q148 169 125 158Q117 180 100 180Q83 180 75 158Q52 169 41 157Q29 146 41 123Q19 116 19 100Q19 84 41 77Q29 54 41 43Q52 31 75 42Q83 20 100 20Z",
  line: "M100 29Q111 29 120 51Q144 40 152 50Q160 58 150 82Q172 91 172 100Q172 109 150 118Q160 142 152 150Q144 160 120 149Q111 171 100 171Q89 171 80 149Q56 160 48 150Q40 142 50 118Q28 109 28 100Q28 91 50 82Q40 58 48 50Q56 40 80 51Q89 29 100 29Z",
  arc: "M50 80Q100 25 150 80",
};

const crest = {
  rim: "M95 6Q100 2 105 6L185 45Q193 49 193 56L180 133Q178 141 173 145L106 193Q100 198 94 193L27 145Q22 141 20 133L7 56Q7 49 15 45Z",
  face: "M100 21L178 59L166 133L100 179L34 133L22 59Z",
  line: "M100 31L167 64L157 128L100 168L43 128L33 64Z",
  arc: "M47 79Q100 27 153 79",
};

const firstDesign = {
  label: "FIRST PAGE",
  shape: pentagon,
  palette: ["#6dd4bc", "#087961", "#106b59"],
};

const designs = [
  firstDesign,
  {
    label: "FEW WORDS",
    shape: pentagon,
    palette: ["#99cdec", "#285f99", "#265c98"],
  },
  {
    label: "THREE DAYS",
    shape: pentagon,
    palette: ["#f39f99", "#a83d38", "#ac3e37"],
  },
  {
    label: "WEEKLY",
    shape: hexagon,
    palette: ["#b0d782", "#4d7e23", "#4a7c28"],
  },
  {
    label: "STREAK",
    shape: hexagon,
    palette: ["#bcb1e4", "#675193", "#634289"],
  },
  {
    label: "STREAK",
    shape: hexagon,
    palette: ["#e9bb79", "#9d562e", "#95522a"],
  },
  {
    label: "LONG FORM",
    shape: octagon,
    palette: ["#e2a0bb", "#913e69", "#913e69"],
  },
  {
    label: "EARLY BIRD",
    shape: octagon,
    palette: ["#efca83", "#a66c27", "#956322"],
  },
  {
    label: "NIGHT",
    shape: octagon,
    palette: ["#a4aee6", "#404d9a", "#404d9a"],
  },
  {
    label: "EDITED",
    shape: shield,
    palette: ["#86cdc2", "#316f80", "#2b6776"],
  },
  {
    label: "EDITED",
    shape: shield,
    palette: ["#dbaedb", "#85508e", "#85508e"],
  },
  { label: "TAGS", shape: shield, palette: ["#c3d494", "#627e39", "#607c36"] },
];

const milestones = [
  {
    label: "CHRONICLE",
    shape: medallion,
    palette: ["#99d6ec", "#2a6883", "#235874"],
    count: "30",
    mark: "M88 80H112V97H88ZM88 85H112M94 77V82M106 77V82",
  },
  {
    label: "HUNDRED DAYS",
    shape: medallion,
    palette: ["#b5d988", "#3c7955", "#2d6547"],
    count: "100",
    mark: "M87 91H105M92 84H110M96 77H115",
  },
  {
    label: "ORBIT",
    shape: rosette,
    palette: ["#c7b0e9", "#694189", "#60417e"],
    count: "365",
    mark: "M100 78A8 8 0 1 1 100 94A8 8 0 1 1 100 78ZM107 78L113 77M116 82L117 86",
  },
  {
    label: "MILESTONE",
    shape: crest,
    palette: ["#f4ce8d", "#9d5523", "#90491d"],
    count: "1000",
    mark: "M100 77L113 86L100 95L87 86ZM95 86H105",
  },
  {
    label: "STEADY FLAME",
    shape: crest,
    palette: ["#f2aa94", "#ac4c50", "#963c40"],
    count: "100",
    mark: "M100 96C90 96 87 89 93 83C94 88 100 85 101 76C107 81 112 86 109 92Q106 96 100 96Z",
  },
  {
    label: "EVERBURN",
    shape: rosette,
    palette: ["#f9ba99", "#9a3957", "#8c284a"],
    count: "365",
    mark: "M100 96C91 96 87 90 93 84C96 88 101 82 102 76C111 83 114 92 105 95M100 94Q96 91 102 87",
  },
  {
    label: "INKWELL",
    shape: crest,
    palette: ["#a1c0f4", "#485699", "#424f88"],
    count: "10K",
    mark: "M95 83H105L111 90V96H89V90ZM95 83V78H105V83",
  },
  {
    label: "WORDCRAFT",
    shape: crest,
    palette: ["#b5a0e8", "#5d3892", "#563180"],
    count: "100K",
    mark: "M89 96L105 78L111 77L109 86L101 92L91 94M89 96L87 98",
  },
  {
    label: "MAGNUM OPUS",
    shape: rosette,
    palette: ["#d6a3ed", "#763877", "#682d68"],
    count: "1M",
    mark: "M87 83L94 87L100 78L106 87L113 83L110 94H90Z",
  },
  {
    label: "TWELVE WEEKS",
    shape: medallion,
    palette: ["#9cd9bd", "#337e66", "#286d56"],
    count: "12",
    mark: "M90 81H108V96H90ZM94 86H104M94 91H102",
  },
  {
    label: "WEEKLY YEAR",
    shape: medallion,
    palette: ["#d9d993", "#748949", "#586e34"],
    count: "52",
    mark: "M87 96V82Q95 81 100 85Q105 81 113 82V96Q105 95 100 98Q95 95 87 96ZM100 85V98",
  },
  {
    label: "WEEKLY ARCHIVE",
    shape: rosette,
    palette: ["#d8b897", "#8b5142", "#754033"],
    count: "100",
    mark: "M88 85H112V96H88ZM86 80H114V85H86ZM97 89H103",
  },
];

function MedalMark({ index }: { index: number }) {
  switch (index) {
    case 0:
      return (
        <g
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="5"
        >
          <path d="M100 124V102M100 101C88 101 80 95 78 82C92 82 99 88 100 101ZM101 98C101 83 110 77 122 75C121 90 114 98 101 98Z" />
        </g>
      );
    case 1:
      return (
        <path
          fill="currentColor"
          d="M98 85Q94 90 95 95C98 93 101 96 98 100C96 103 91 99 92 95Q93 88 98 85ZM107 85Q103 90 104 95C107 93 110 96 107 100C105 103 100 99 101 95Q102 88 107 85Z"
        />
      );
    case 2:
      return (
        <path
          fill="currentColor"
          d="M94 97Q108 94 107 103Q107 109 99 112Q109 113 108 121Q107 128 93 132L93 131Q103 126 103 119Q103 112 95 113L95 112Q102 110 102 104Q102 98 98 98Q94 99 92 105H91L93 97Z"
        />
      );
    case 3:
      return (
        <path
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="5"
          d="M100 86Q88 79 76 82V118Q89 114 100 122Q111 114 124 118V82Q112 79 100 86V122"
        />
      );
    case 7:
      return (
        <path
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="5"
          d="M76 116H124M84 116a16 16 0 0 1 32 0M100 78v10M78 90l6 6M122 90l-6 6"
        />
      );
    case 8:
      return (
        <path
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="5"
          d="M124 116A24 24 0 1 1 108 78A21 21 0 0 0 124 116Z"
        />
      );
    case 11:
      return (
        <path
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="5"
          d="M78 78H100L124 102L102 124L78 100ZM90 90H93"
        />
      );
    default: {
      const number =
        index === 4
          ? 7
          : index === 5
            ? 30
            : index === 6
              ? 500
              : index === 9
                ? 5
                : 10;
      return (
        <text
          fill="currentColor"
          fontSize={number === 500 ? 31 : 44}
          fontWeight="bold"
          textAnchor="middle"
          x="100"
          y={number === 500 ? 110 : 116}
          style={{ fontVariantNumeric: "oldstyle-nums" }}
        >
          {number}
        </text>
      );
    }
  }
}

export function MedalArt({
  index,
  year,
  locked,
}: {
  index: number;
  year: number;
  locked: boolean;
}) {
  const id = useId();
  const milestone = milestones[index - designs.length];
  const { label, shape, palette } = milestone ?? designs[index] ?? firstDesign;
  const [light, dark, ink] = palette;
  const metal = `${id}-metal`;
  const gem = `${id}-gem`;
  const arc = `${id}-arc`;
  const clip = `${id}-face`;
  const brass = locked ? "#b8b39e" : "#fff0bf";

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 200"
      width="100%"
      height="100%"
      fontFamily="Georgia, serif"
    >
      <defs>
        <linearGradient id={metal} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={locked ? "#aab0be" : "#fff3c2"} />
          <stop offset=".38" stopColor={locked ? "#777c91" : "#dbb661"} />
          <stop offset=".68" stopColor={locked ? "#53586f" : "#94722b"} />
          <stop offset="1" stopColor={locked ? "#969aad" : "#f4da8e"} />
        </linearGradient>
        <radialGradient id={gem} cx=".31" cy=".21" r=".87">
          <stop offset="0" stopColor={locked ? "#73798e" : light} />
          <stop offset="1" stopColor={locked ? "#3b405a" : dark} />
        </radialGradient>
        <clipPath id={clip}>
          <path d={shape.face} />
        </clipPath>
        <path id={arc} d={shape.arc} />
      </defs>
      <path d={shape.rim} fill={`url(#${metal})`} />
      <path d={shape.face} fill={`url(#${gem})`} />
      <ellipse
        cx="68"
        cy="58"
        rx="48"
        ry="21"
        transform="rotate(-34 68 58)"
        fill="#fff"
        opacity={locked ? ".08" : ".16"}
        clipPath={`url(#${clip})`}
      />
      <path
        d={shape.line}
        fill="none"
        stroke={`url(#${metal})`}
        strokeWidth="1.4"
      />
      <circle
        cx="100"
        cy="103"
        r="40"
        fill={locked ? "#787d91" : `url(#${metal})`}
      />
      <circle cx="100" cy="103" r="34" fill={locked ? "#969aab" : "#fdf8e7"} />
      <text
        fill={brass}
        fontSize={
          shape === pentagon ? 11 : milestone && label.length > 11 ? 10.5 : 12
        }
        fontWeight="bold"
        letterSpacing={shape === pentagon ? 1.5 : 2}
        textAnchor="middle"
      >
        <textPath href={`#${arc}`} startOffset="50%">
          {label}
        </textPath>
      </text>
      <g color={locked ? "#3b405a" : ink}>
        {milestone ? (
          <>
            <path
              d={milestone.mark}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text
              x="100"
              y="123"
              fill="currentColor"
              fontSize={milestone.count.length > 3 ? "20" : "25"}
              fontWeight="bold"
              textAnchor="middle"
            >
              {milestone.count}
            </text>
          </>
        ) : (
          <MedalMark index={index} />
        )}
      </g>
      <text
        x="100"
        y={shape === hexagon ? "160" : "165"}
        fill={brass}
        fontSize="13"
        fontWeight="bold"
        letterSpacing="2"
        textAnchor="middle"
        style={{ fontVariantNumeric: "oldstyle-nums" }}
      >
        {year}
      </text>
    </svg>
  );
}
