# Downloads fresh OpenStreetMap data for Unecha into map/unecha.osm.json
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File tools/download-map.ps1
# The bbox must match UNECHA_BBOX in src/osm.js (south,west,north,east).

$bbox = "52.825,32.640,52.870,32.720"
$query = @"
[out:json][timeout:180];
(
  way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|track|pedestrian)$"]($bbox);
  way["building"]($bbox);
  way["railway"="rail"]($bbox);
  way["landuse"]($bbox); relation["landuse"]($bbox);
  way["natural"~"^(wood|water|scrub|grassland|wetland|heath)$"]($bbox); relation["natural"~"^(wood|water|wetland)$"]($bbox);
  way["leisure"~"^(park|pitch|stadium|garden|playground)$"]($bbox);
  way["amenity"="parking"]($bbox);
  way["waterway"~"^(river|stream|canal)$"]($bbox);
  node["natural"="tree"]($bbox);
);
out geom;
"@

$queryFile = New-TemporaryFile
Set-Content -Path $queryFile -Value $query -Encoding ascii
$out = Join-Path $PSScriptRoot "..\map\unecha.osm.json"

Write-Host "Downloading OpenStreetMap data (up to a minute)..."
curl.exe -s -f -A "map-tool/1.0" --data-urlencode "data@$queryFile" "https://overpass-api.de/api/interpreter" -o $out
if ($LASTEXITCODE -eq 0) { Write-Host "Done: $out" } else { Write-Host "Download failed, try again later." }
Remove-Item $queryFile
