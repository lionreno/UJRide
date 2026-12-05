# ==============================================================================
# UJRide GIS Data Extraction Script
# Extracts the drivable road network within the Jeddah coverage polygon via OSMnx
# and exports street names, lengths, and road classifications to CSV.
# ==============================================================================
import json
import osmnx as ox
from shapely.geometry import Polygon

# 1. Configure Overpass API server endpoint
ox.settings.overpass_endpoint = "https://overpass.kumi.systems/api/interpreter"

# 2. Define exact polygon coordinates extracted from the KML file for the UjRide coverage area
polygon_coords = [
    (39.17462181885353, 21.56742444111831),
    (39.18197675295433, 21.56440051884931),
    (39.20765098515644, 21.57853069053338),
    (39.22511757758242, 21.58369630439077),
    (39.19534964316852, 21.6245937876842),
    (39.17462181885353, 21.56742444111831)
]

# Create a Shapely Polygon object from the coordinate list
coverage_polygon = Polygon(polygon_coords)

# 3. Download the complete drivable road network within the polygon without excluding minor streets
graph = ox.graph_from_polygon(coverage_polygon, network_type="drive")

# 4. Convert the road network graph into GeoDataFrames (nodes and edges)
nodes, edges = ox.graph_to_gdfs(graph)

# 5. Handle missing street names by assigning a default label for unnamed residential alleys
edges["name"] = edges["name"].fillna("Unnamed / Residential Alley")

# Extract the relevant columns (street name, length, and highway type)
all_streets = edges[["name", "length", "highway"]]

# Display the total number of road segments and preview the first 25 rows
print(f"Total road segments and paths in coverage area: {len(all_streets)}")
print(all_streets.head(25))

# 6. Export the complete street network to a CSV file
all_streets.to_csv("UjRide_All_Streets_Network.csv")
print("\nFull road network successfully saved as: UjRide_All_Streets_Network.csv")

# 7. Export unique named streets to a JavaScript dataset for the UjRide web portal
named_edges = edges[edges["name"] != "Unnamed / Residential Alley"].copy()
streets_list = []
seen_names = set()

for idx, row in named_edges.iterrows():
    street_name = row["name"][0] if isinstance(row["name"], list) else str(row["name"])
    if street_name not in seen_names:
        seen_names.add(street_name)
        centroid = row["geometry"].centroid
        streets_list.append({
            "name": street_name,
            "lat": round(centroid.y, 6),
            "lng": round(centroid.x, 6),
            "type": str(row["highway"])
        })

with open("../js/streets-data.js", "w", encoding="utf-8") as f:
    f.write("// Auto-generated street network data from OSMnx for UjRide\n")
    f.write(f"const UJRIDE_STREETS_NETWORK = {json.dumps(streets_list, ensure_ascii=False, indent=2)};\n")

print(f"Exported {len(streets_list)} unique streets to ../js/streets-data.js")
