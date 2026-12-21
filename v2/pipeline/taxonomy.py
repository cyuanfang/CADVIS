"""
CADVIS v2 Pipeline — CAAD Domain Taxonomy & Structured Keyword Extraction

Classifies papers into curated Computer-Aided Architectural Design (CAAD) domains
and extracts canonical research keywords/phrases from titles (and optional abstracts/raw keywords).
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class DomainRule:
    id: str
    label: str
    color: str
    description: str
    patterns: tuple[str, ...]


DOMAIN_RULES: tuple[DomainRule, ...] = (
    DomainRule(
        id="ai_ml",
        label="AI & Machine Learning",
        color="#0f766e",
        description="Generative AI, LLMs, deep learning, diffusion models, computer vision, and neural design assistants.",
        patterns=(
            r"\b(?:artificial intelligence|machine learning|deep learning|neural network|reinforcement learning)\b",
            r"\b(?:generative ai|genai|llm|large language model|diffusion model|stable diffusion|midjourney|gpt|vision-language|multimodal)\b",
            r"\b(?:gan|cgan|pix2pix|graph neural|gnn|cnn|transformer|explainable ai|xai|computer vision|ai-driven|ai-assisted|ai-enabled)\b",
            r"\b(?:prompt engineering|text-to-image|text-to-3d|image-to-3d|semantic segmentation|object detection|neural radiance|nerf)\b",
        ),
    ),
    DomainRule(
        id="robotic_fab",
        label="Robotic & Digital Fabrication",
        color="#c2410c",
        description="Robotic assembly, 3D printing, additive manufacturing, CNC milling, and fabrication-aware workflows.",
        patterns=(
            r"\b(?:robotic|robots?|human-robot|multi-robot|collaborative robot|cobot)\b",
            r"\b(?:3d print\w*|additive manufactur\w*|extrusion|clay printing|concrete printing|earth printing|pellet extrusion)\b",
            r"\b(?:digital fabrication|fabrication|cnc|milling|hot-wire|laser cut\w*|wire cutting|incremental sheet)\b",
            r"\b(?:automated assembly|robotic assembly|prefabricat\w*|modular construction|joinery|timber assembly|masonry)\b",
        ),
    ),
    DomainRule(
        id="bim_twin",
        label="BIM & Digital Twin",
        color="#2563eb",
        description="Building Information Modeling, IFC interoperability, digital twins, scan-to-BIM, and construction informatics.",
        patterns=(
            r"\b(?:bim|hbim|scan-to-bim|building information model\w*|ifc|openbim)\b",
            r"\b(?:digital twin\w*|facility management|facility operation|asset management|smart building)\b",
            r"\b(?:point cloud|lidar|photogrammetry|3d scan\w*|as-built|construction management|lifecycle|life cycle)\b",
            r"\b(?:ontology|knowledge graph|semantic web|linked data|compliance checking|code checking|automated checking)\b",
        ),
    ),
    DomainRule(
        id="generative_param",
        label="Generative & Parametric Design",
        color="#7c3aed",
        description="Algorithmic form-finding, parametric modeling, evolutionary optimization, shape grammars, and floor plan generation.",
        patterns=(
            r"\b(?:parametric|algorithmic|computational design|generative design|procedural)\b",
            r"\b(?:multi-objective|evolutionary|genetic algorithm|topology optimization|form-finding|form finding|morphogenesis)\b",
            r"\b(?:shape grammar|spatial grammar|cellular automata|agent-based|swarm|voxel|tessellation|voronoi|subdivision)\b",
            r"\b(?:floor ?plan|layout generation|spatial layout|space planning|grasshopper|rhino)\b",
        ),
    ),
    DomainRule(
        id="urban_city",
        label="Urban Analytics & Smart Cities",
        color="#0369a1",
        description="Urban morphology, streetscape analytics, pedestrian mobility, GIS, neighborhood planning, and urban climate.",
        patterns=(
            r"\b(?:urban|city|cities|neighborhood|neighbourhood|district|streetscape|street view|master ?plan\w*)\b",
            r"\b(?:pedestrian|walkability|mobility|transit|traffic|public space|plaza|open space|zoning|land use)\b",
            r"\b(?:gis|geospatial|spatial syntax|space syntax|isovist|urban morphology|smart city|smart cities)\b",
        ),
    ),
    DomainRule(
        id="xr_spatial",
        label="VR / AR & Spatial Computing",
        color="#be123c",
        description="Virtual, augmented, and mixed reality, immersive environments, metaverse, and interactive visualization.",
        patterns=(
            r"\b(?:virtual reality|augmented reality|mixed reality|extended reality|vr|ar|mr|xr)\b",
            r"\b(?:immersive|metaverse|spatial computing|hologram|head-mounted|hmd|hololens|game engine|unity|unreal)\b",
            r"\b(?:virtual environment|interactive visualization|tangible interface|real-time rendering)\b",
        ),
    ),
    DomainRule(
        id="sustainability_env",
        label="Sustainability & Performance",
        color="#047857",
        description="Energy simulation, daylighting, thermal comfort, carbon reduction, circular reuse, and climate resilience.",
        patterns=(
            r"\b(?:sustainab\w*|energy|daylight\w*|solar|photovoltaic|thermal|microclimate|wind|airflow|cfd|ventilation)\b",
            r"\b(?:carbon|embodied carbon|net-zero|retrofit|climate|resilience|circular|reuse|recycling|deconstruction)\b",
            r"\b(?:environmental performance|building performance|acoustic|heat island|green facade|green roof|shading|facade)\b",
        ),
    ),
    DomainRule(
        id="human_cognition",
        label="Human-Centered & Cognition",
        color="#b45309",
        description="Human perception, spatial cognition, biometrics (EEG/eye-tracking), inclusive accessibility, and participatory design.",
        patterns=(
            r"\b(?:human-centric|human-centered|human-centred|user experience|ux|perception|emotion\w*|affective|well-being|wellbeing)\b",
            r"\b(?:cognition|cognitive|eye-tracking|eye tracking|eeg|biometric|physiological|visual attention|wayfinding)\b",
            r"\b(?:inclusive|accessibility|elderly|aging|ageing|participatory|co-design|crowdsourc\w*|social)\b",
        ),
    ),
    DomainRule(
        id="material_bio",
        label="Material, Structure & Bio-Design",
        color="#7c2d12",
        description="Bio-materials, mycelium, timber & bamboo structures, origami/deployable systems, and material intelligence.",
        patterns=(
            r"\b(?:timber|wood|bamboo|mycelium|bio-inspired|bio-based|biomimetic|living material|hygroscopic|clay|earth|hemp)\b",
            r"\b(?:structural|shell|gridshell|origami|kirigami|deployable|kinetic|auxetic|bending-active|tensegrity|textile|knitted|woven)\b",
            r"\b(?:material intelligence|programmable matter|4d printing|self-assembly|recycled material)\b",
        ),
    ),
    DomainRule(
        id="pedagogy_collab",
        label="Pedagogy, Heritage & Workflows",
        color="#4f46e5",
        description="Design education, architectural studios, cultural heritage preservation, and collaborative design workflows.",
        patterns=(
            r"\b(?:education|pedagog\w*|curriculum|studio|teaching|learning|student\w*|workshop)\b",
            r"\b(?:heritage|historic|cultural|vernacular|conservation|restoration|preservation|museum|exhibition)\b",
            r"\b(?:collaborat\w*|remote|workflow|design process|design thinking|sketch\w*|creativity)\b",
        ),
    ),
)

COMPILED_DOMAINS = [
    (rule, [re.compile(p, re.IGNORECASE) for p in rule.patterns]) for rule in DOMAIN_RULES
]

# Curated multi-word CAAD concepts & canonical synonyms for clean keyword graph & word cloud
CANONICAL_CONCEPTS: tuple[tuple[str, str], ...] = (
    (r"\b(?:large language models?|llms?)\b", "Large Language Model"),
    (r"\b(?:generative ai|genai)\b", "Generative AI"),
    (r"\b(?:artificial intelligence|\bai\b)\b", "Artificial Intelligence"),
    (r"\b(?:machine learning|\bml\b)\b", "Machine Learning"),
    (r"\b(?:deep learning)\b", "Deep Learning"),
    (r"\b(?:reinforcement learning)\b", "Reinforcement Learning"),
    (r"\b(?:diffusion models?|stable diffusion)\b", "Diffusion Model"),
    (r"\b(?:graph neural networks?|\bgnn\b)\b", "Graph Neural Network"),
    (r"\b(?:explainable ai|\bxai\b)\b", "Explainable AI"),
    (r"\b(?:computer vision)\b", "Computer Vision"),
    (r"\b(?:neural networks?)\b", "Neural Network"),
    (r"\b(?:digital twin\w*)\b", "Digital Twin"),
    (r"\b(?:building information model\w*|\bbim\b)\b", "BIM"),
    (r"\b(?:hbim)\b", "HBIM"),
    (r"\b(?:scan-to-bim)\b", "Scan-to-BIM"),
    (r"\b(?:point clouds?)\b", "Point Cloud"),
    (r"\b(?:knowledge graphs?)\b", "Knowledge Graph"),
    (r"\b(?:robotic fabrication)\b", "Robotic Fabrication"),
    (r"\b(?:robotic assembly)\b", "Robotic Assembly"),
    (r"\b(?:digital fabrication)\b", "Digital Fabrication"),
    (r"\b(?:human-robot collaboration|human-robot)\b", "Human-Robot Collaboration"),
    (r"\b(?:3d print\w*)\b", "3D Printing"),
    (r"\b(?:additive manufactur\w*)\b", "Additive Manufacturing"),
    (r"\b(?:robotic\w*|robots?)\b", "Robotics"),
    (r"\b(?:timber|wood)\b", "Timber"),
    (r"\b(?:bamboo)\b", "Bamboo"),
    (r"\b(?:mycelium)\b", "Mycelium"),
    (r"\b(?:clay|ceramic)\b", "Clay & Ceramics"),
    (r"\b(?:concrete)\b", "Concrete"),
    (r"\b(?:earth|earthen|rammed earth)\b", "Earth Construction"),
    (r"\b(?:computational design)\b", "Computational Design"),
    (r"\b(?:generative design)\b", "Generative Design"),
    (r"\b(?:parametric design|parametric)\b", "Parametric Design"),
    (r"\b(?:multi-objective optimization|multi-objective)\b", "Multi-Objective Optimization"),
    (r"\b(?:topology optimization)\b", "Topology Optimization"),
    (r"\b(?:shape grammars?)\b", "Shape Grammar"),
    (r"\b(?:agent-based)\b", "Agent-Based Modeling"),
    (r"\b(?:form[- ]finding)\b", "Form-Finding"),
    (r"\b(?:floor ?plans?|layout generation)\b", "Floor Plan Generation"),
    (r"\b(?:virtual reality|\bvr\b)\b", "Virtual Reality"),
    (r"\b(?:augmented reality|\bar\b)\b", "Augmented Reality"),
    (r"\b(?:mixed reality|\bmr\b|\bxr\b|extended reality)\b", "Mixed Reality"),
    (r"\b(?:spatial computing)\b", "Spatial Computing"),
    (r"\b(?:metaverse)\b", "Metaverse"),
    (r"\b(?:immersive)\b", "Immersive Environment"),
    (r"\b(?:urban morphology)\b", "Urban Morphology"),
    (r"\b(?:urban design|urban planning|urban)\b", "Urban Design"),
    (r"\b(?:streetscape|street view)\b", "Streetscape"),
    (r"\b(?:pedestrian|walkability)\b", "Pedestrian Mobility"),
    (r"\b(?:space syntax|spatial syntax)\b", "Space Syntax"),
    (r"\b(?:public space)\b", "Public Space"),
    (r"\b(?:smart cit(?:y|ies))\b", "Smart City"),
    (r"\b(?:daylight\w*)\b", "Daylighting"),
    (r"\b(?:thermal comfort|thermal)\b", "Thermal Performance"),
    (r"\b(?:microclimate)\b", "Microclimate"),
    (r"\b(?:solar|photovoltaic)\b", "Solar Energy"),
    (r"\b(?:energy|retrofit)\b", "Building Energy"),
    (r"\b(?:carbon|embodied carbon)\b", "Carbon Reduction"),
    (r"\b(?:circular|reuse|deconstruction)\b", "Circular Architecture"),
    (r"\b(?:sustainab\w*)\b", "Sustainability"),
    (r"\b(?:facade|façade)\b", "Facade Design"),
    (r"\b(?:acoustic\w*)\b", "Acoustics"),
    (r"\b(?:cultural heritage|heritage)\b", "Cultural Heritage"),
    (r"\b(?:eye[- ]tracking)\b", "Eye-Tracking"),
    (r"\b(?:human-cent(?:ric|ered|red))\b", "Human-Centered Design"),
    (r"\b(?:participatory|co-design)\b", "Participatory Design"),
    (r"\b(?:accessibility|inclusive)\b", "Inclusive Accessibility"),
    (r"\b(?:design studio|pedagog\w*|education)\b", "Design Education"),
    (r"\b(?:modular|prefabricat\w*)\b", "Modular Construction"),
    (r"\b(?:origami|deployable|kinetic)\b", "Kinetic & Origami"),
    (r"\b(?:bio-inspired|biomimetic|bio-based)\b", "Bio-Design"),
    (r"\b(?:optimization|optimisation)\b", "Optimization"),
    (r"\b(?:simulation)\b", "Simulation"),
    (r"\b(?:collaboration|collaborative)\b", "Collaborative Design"),
    (r"\b(?:housing|residential)\b", "Residential Design"),
    (r"\b(?:sketch\w*)\b", "Design Sketching"),
)

COMPILED_CONCEPTS = [(re.compile(pat, re.IGNORECASE), label) for pat, label in CANONICAL_CONCEPTS]


def classify_paper(title: str, abstract: str = "", raw_keywords: list[str] | None = None) -> tuple[list[str], list[str]]:
    """
    Returns (domain_ids, extracted_keywords) for a paper.
    Always assigns at least one domain (falling back to 'generative_param' if general CAAD).
    """
    corpus = " ".join([title or "", abstract or "", " ".join(raw_keywords or [])])

    domain_scores: list[tuple[int, str]] = []
    for rule, regexes in COMPILED_DOMAINS:
        hits = sum(1 for rx in regexes if rx.search(corpus))
        if hits > 0:
            domain_scores.append((hits, rule.id))

    domain_scores.sort(key=lambda x: (-x[0], x[1]))
    domains = [d_id for _, d_id in domain_scores[:3]]
    if not domains:
        domains = ["generative_param"]

    # Extract normalized canonical keywords
    keywords: list[str] = []
    seen = set()

    # Prefer explicit raw keywords if available
    for kw in raw_keywords or []:
        k = re.sub(r"\s+", " ", kw).strip()
        if k and k.lower() not in seen:
            seen.add(k.lower())
            keywords.append(k)

    for rx, canonical in COMPILED_CONCEPTS:
        if rx.search(corpus) and canonical.lower() not in seen:
            seen.add(canonical.lower())
            keywords.append(canonical)

    # Guarantee at least 1 keyword using primary domain label
    if not keywords:
        primary_label = next(r.label for r in DOMAIN_RULES if r.id == domains[0])
        keywords.append(primary_label)

    return domains, keywords
