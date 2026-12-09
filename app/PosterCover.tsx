import district from "../data.json";
import walking from "../walking.json";
import water from "../water.json";
import "./poster.css";

// Both the photograph and the vector geometries use ETRS89 / UTM zone 33N.
const originEasting = 388700;
const originNorthing = 5821350;
const metresPerUnit = 10.6;
const imageBounds = { west: 388000, south: 5813000, east: 402000, north: 5822000 };
const x = (east: number) => (east - originEasting) / metresPerUnit;
const y = (north: number) => (originNorthing - north) / metresPerUnit;
const projectPath = (points: number[][], closed = false) => points.map(([east, north], i) =>
  `${i ? "L" : "M"}${x(east).toFixed(1)} ${y(north).toFixed(1)}`,
).join("") + (closed ? "Z" : "");

const blockOutlines = district.blocks.flatMap(block => block.rings.map(ring => projectPath(ring, true))).join("");
const waterways = water.waterways.map(waterway => projectPath(waterway.path)).join("");
const waterEdges = water.rings.map(ring => projectPath(ring, true)).join("");
const candidates = walking.scenarios.map(site => ({ name: site.name, x: x(site.x), y: y(site.y) }));

// Columns are windows into one continuous orthophoto. Their staggered edges do not encode distances.
const tiles = [
  "....xx..",
  "..xxxx..",
  ".xxx.xxx",
  "..xxxxx.",
  "xxxx.xx.",
  ".xxxxx..",
  "..xxx...",
].flatMap((row, r) => [...row].flatMap((cell, c) =>
  cell === "x" ? [{ x: c * 104, y: r * 76, width: 104, height: 76 }] : [],
));

export default function PosterCover() {
  return (
    <header className="poster-cover">
      <div className="poster-cover__film" aria-hidden="true" />
      <div className="poster-cover__heading">
        <h1>Brunnen<wbr />wege</h1>
        <p>Trinkwasser zu Fuß in<br /><strong>Friedrichshain-Kreuzberg</strong></p>
      </div>

      <svg className="poster-plate" viewBox="-14 -12 865 564" role="img" aria-labelledby="poster-map-title poster-map-description">
        <title id="poster-map-title">Luftbildcollage von Friedrichshain-Kreuzberg</title>
        <desc id="poster-map-description">Oberer Ausschnitt eines Berliner Luftbilds mit den Konturen der bewohnten Blöcke und Gewässer.</desc>
        <defs>
          <clipPath id="poster-photo-windows">
            {tiles.map(tile => <rect key={tile.x + "/" + tile.y} {...tile} />)}
          </clipPath>
          <path id="poster-block-outlines" d={blockOutlines} />
          <path id="poster-waterways" d={waterways} />
          <path id="poster-water-edges" d={waterEdges} />
        </defs>

        <g className="poster-plate__underlay" fill="none" aria-hidden="true">
          <use href="#poster-water-edges" />
          <use href="#poster-waterways" />
          <use href="#poster-block-outlines" />
        </g>

        <g clipPath="url(#poster-photo-windows)" aria-hidden="true">
          <rect x="0" y="0" width="832" height="532" fill="#242424" />
          <image
            href="/luftbild-berlin.jpg"
            x={x(imageBounds.west)} y={y(imageBounds.north)}
            width={(imageBounds.east - imageBounds.west) / metresPerUnit}
            height={(imageBounds.north - imageBounds.south) / metresPerUnit}
            preserveAspectRatio="none" className="poster-plate__photograph"
          />
          <g className="poster-plate__tile-tones">
            <rect x="416" y="0" width="104" height="76" fill="white" opacity=".16" />
            <rect x="520" y="0" width="104" height="152" fill="black" opacity=".34" />
            <rect x="104" y="152" width="104" height="76" fill="white" opacity=".24" />
            <rect x="312" y="152" width="104" height="76" fill="black" opacity=".3" />
            <rect x="312" y="228" width="104" height="76" fill="white" opacity=".2" />
            <rect x="0" y="304" width="208" height="76" fill="black" opacity=".26" />
            <rect x="416" y="380" width="104" height="76" fill="white" opacity=".16" />
          </g>
          <g fill="none" stroke="#fff">
            <use href="#poster-water-edges" opacity=".84" strokeWidth="1.1" />
            <use href="#poster-waterways" opacity=".85" strokeWidth=".7" />
            <use href="#poster-block-outlines" opacity=".9" strokeWidth=".64" />
          </g>
        </g>

        <g className="poster-plate__seams" aria-hidden="true">
          {tiles.map(tile => <rect key={tile.x + "/" + tile.y} {...tile} />)}
        </g>
        {candidates.map(site => (
          <g key={site.name} transform={`translate(${site.x} ${site.y})`} className="poster-plate__site">
            <circle r="7" />
            <circle r="2" />
            <text x="11" y="-8">{site.name}</text>
          </g>
        ))}
        <g transform="translate(630 470)" className="poster-plate__scale" aria-hidden="true">
          <path d={`M0 -5V0H${500 / metresPerUnit}V-5`} fill="none" />
          <text y="15">500 m</text>
        </g>
      </svg>

      <div className="poster-cover__caption">
        <div className="poster-cover__foot">
          <p>Am Viktoriapark würde ein neuer Trinkbrunnen mehr Menschen erreichen. Auf Stralau würde er fast die ganze Versorgungslücke schließen.</p>
          <a href="#kartenanalyse">Zur interaktiven Karte <span aria-hidden="true">↓</span></a>
        </div>
        <p className="poster-cover__folio">
          Luftbild Berlin 2025<br />
          <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap-Mitwirkende</a>
        </p>
      </div>
    </header>
  );
}
