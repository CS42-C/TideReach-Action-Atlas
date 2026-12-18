"""
Tidereach Offshore · Action Atlas
Synthetic data generator.

Builds a fictional FPSO operator (1 HQ, 4 GBS centres, 14 FPSOs in 3 basins) and three years
of incidents, investigations, flash alerts, applicability checks and actions.

Outputs
    data/tidereach.db          SQLite database built from data/schema.sql
    data/csv/*.csv             one CSV per table
    docs/assets/data/atlas.json compact export consumed by the web app

Usage
    python data/generate.py            (seed 42, as-of 2026-12-18)
    python data/generate.py --seed 7 --asof 2026-06-30
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import sqlite3
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WEB_DATA = ROOT / "docs" / "assets" / "data"

START = date(2024, 1, 1)

# --------------------------------------------------------------------------------------
# Reference data
# --------------------------------------------------------------------------------------

BASINS = [
    ("AMS", "Americas South", "Santos,Campos"),
    ("ATL", "Atlantic", "Gulf of Guinea,Guyana-Suriname"),
    ("APAC", "Asia Pacific", "Malaysia,NW Australia"),
]

# site_id, name, type, basin, sub_basin, country, city/field, lat, lon, first_oil, pob, name pool
SITES = [
    ("HQ-OSL", "Tidereach Group Headquarters", "HQ", None, None, "Norway", "Oslo", 59.91, 10.75, None, 640, "NO"),
    ("GBS-KRK", "GBS Europe", "GBS", None, None, "Poland", "Kraków", 50.06, 19.94, None, 520, "PL"),
    ("GBS-BOG", "GBS Americas", "GBS", None, None, "Colombia", "Bogotá", 4.71, -74.07, None, 430, "CO"),
    ("GBS-KUL", "GBS Asia", "GBS", None, None, "Malaysia", "Kuala Lumpur", 3.14, 101.69, None, 470, "MY"),
    ("GBS-CPT", "GBS Africa", "GBS", None, None, "South Africa", "Cape Town", -33.92, 18.42, None, 310, "ZA"),
    # Americas South
    ("ALD", "TR Aldebaran", "FPSO", "AMS", "Santos", "Brazil", "Santos Basin", -25.20, -43.05, 2019, 160, "BR"),
    ("CAP", "TR Capella", "FPSO", "AMS", "Santos", "Brazil", "Santos Basin", -24.55, -42.35, 2021, 158, "BR"),
    ("MIR", "TR Mira", "FPSO", "AMS", "Santos", "Brazil", "Santos Basin", -25.85, -43.70, 2023, 165, "BR"),
    ("RIG", "TR Rigel", "FPSO", "AMS", "Campos", "Brazil", "Campos Basin", -22.40, -40.10, 2016, 150, "BR"),
    ("DEN", "TR Deneb", "FPSO", "AMS", "Campos", "Brazil", "Campos Basin", -21.85, -39.75, 2018, 152, "BR"),
    # Atlantic
    ("ALT", "TR Altair", "FPSO", "ATL", "Gulf of Guinea", "Nigeria", "Niger Delta offshore", 3.55, 5.05, 2015, 140, "NG"),
    ("VEG", "TR Vega", "FPSO", "ATL", "Gulf of Guinea", "Ghana", "Tano Basin", 4.45, -2.90, 2017, 135, "GH"),
    ("SPI", "TR Spica", "FPSO", "ATL", "Gulf of Guinea", "Equatorial Guinea", "Rio Muni offshore", 1.90, 8.60, 2014, 130, "NG"),
    ("ANT", "TR Antares", "FPSO", "ATL", "Guyana-Suriname", "Guyana", "Stabroek area", 8.10, -56.85, 2022, 170, "GY"),
    ("POL", "TR Pollux", "FPSO", "ATL", "Guyana-Suriname", "Suriname", "Block 58 area", 7.55, -55.40, 2025, 168, "GY"),
    # Asia Pacific
    ("CAS", "TR Castor", "FPSO", "APAC", "Malaysia", "Malaysia", "Sarawak offshore", 5.30, 112.60, 2016, 120, "MY"),
    ("ELE", "TR Electra", "FPSO", "APAC", "Malaysia", "Malaysia", "Sabah offshore", 6.15, 115.05, 2020, 125, "MY"),
    ("BEL", "TR Bellatrix", "FPSO", "APAC", "NW Australia", "Australia", "Carnarvon Basin", -19.45, 115.35, 2018, 110, "AU"),
    ("ACR", "TR Acrux", "FPSO", "APAC", "NW Australia", "Australia", "Exmouth Plateau", -19.95, 112.90, 2021, 115, "AU"),
]

NAMES = {
    "NO": (["Ingrid", "Lars", "Sigrid", "Henrik", "Astrid", "Eirik", "Kari", "Magnus", "Solveig", "Anders", "Marit", "Tor"],
           ["Hansen", "Johansen", "Olsen", "Larsen", "Berg", "Haugen", "Lie", "Dahl", "Strand", "Moen", "Lund", "Solberg"]),
    "PL": (["Agnieszka", "Piotr", "Katarzyna", "Tomasz", "Magdalena", "Paweł", "Joanna", "Michał", "Natalia", "Krzysztof", "Ewa", "Marcin"],
           ["Nowak", "Kowalski", "Wiśniewska", "Wójcik", "Kamińska", "Lewandowski", "Zielińska", "Szymański", "Dąbrowska", "Kozłowski", "Mazur", "Krawczyk"]),
    "CO": (["Valentina", "Santiago", "Camila", "Andrés", "Daniela", "Juan Pablo", "Mariana", "Felipe", "Laura", "Sebastián", "Natalia", "Carlos"],
           ["Rodríguez", "Gómez", "Martínez", "Restrepo", "Vargas", "Castro", "Ospina", "Rojas", "Herrera", "Moreno", "Cárdenas", "Salazar"]),
    "MY": (["Nurul", "Ahmad", "Siti", "Hafiz", "Mei Ling", "Wei Jie", "Priya", "Arjun", "Farah", "Iskandar", "Aisyah", "Kumar"],
           ["Abdullah", "Ismail", "Tan", "Lim", "Wong", "Rahman", "Nair", "Hassan", "Chong", "Yusof", "Subramaniam", "Ong"]),
    "ZA": (["Thandiwe", "Pieter", "Lerato", "Johan", "Naledi", "Sipho", "Annelie", "Kagiso", "Zanele", "Ruan", "Ayesha", "Themba"],
           ["Nkosi", "van der Merwe", "Dlamini", "Botha", "Mokoena", "Pillay", "Naidoo", "Khumalo", "du Plessis", "Mahlangu", "Adams", "Ndlovu"]),
    "BR": (["Ana Clara", "Rafael", "Juliana", "Thiago", "Beatriz", "Lucas", "Fernanda", "Gustavo", "Larissa", "Rodrigo", "Patrícia", "Mateus"],
           ["Silva", "Santos", "Oliveira", "Souza", "Ferreira", "Almeida", "Carvalho", "Ribeiro", "Barbosa", "Rocha", "Teixeira", "Cardoso"]),
    "NG": (["Chiamaka", "Emeka", "Ngozi", "Oluwaseun", "Adaeze", "Ibrahim", "Funmilayo", "Chinedu", "Aisha", "Tunde", "Ifeoma", "Musa"],
           ["Okafor", "Adeyemi", "Nwosu", "Balogun", "Eze", "Bello", "Okonkwo", "Adebayo", "Obi", "Abubakar", "Uche", "Danjuma"]),
    "GH": (["Akosua", "Kwame", "Abena", "Kofi", "Efua", "Yaw", "Adwoa", "Kwesi", "Ama", "Nana", "Esi", "Kojo"],
           ["Mensah", "Owusu", "Boateng", "Asante", "Appiah", "Osei", "Agyeman", "Darko", "Ofori", "Amoah", "Quaye", "Tetteh"]),
    "GY": (["Shanice", "Devon", "Anjali", "Marlon", "Keisha", "Ravi", "Tamika", "Andre", "Savitri", "Jermaine", "Nadira", "Troy"],
           ["Persaud", "Singh", "Williams", "Ramdass", "Thomas", "Baptiste", "Ali", "Fraser", "Kissoon", "Charles", "Mohamed", "Hinds"]),
    "AU": (["Chloe", "Jack", "Olivia", "Liam", "Isla", "Noah", "Sienna", "Cooper", "Matilda", "Riley", "Harper", "Lachlan"],
           ["Smith", "Taylor", "Brown", "Wilson", "Murphy", "Kelly", "Walker", "Mitchell", "Campbell", "Stewart", "Ryan", "Hughes"]),
}
EXPAT_POOLS = ["NO", "BR", "AU", "PL", "ZA", "NG", "MY"]

# --------------------------------------------------------------------------------------
# FPSO template: zones (clickable parts of the vessel) and equipment
# The keys are shared with the 3D model in docs/assets/js/models/fpso.js
# --------------------------------------------------------------------------------------

FPSO_ZONES = [
    # key, name, department
    ("turret", "Turret & mooring", "Marine"),
    ("m_sep", "Module 1 · Separation", "Operations"),
    ("m_comp", "Module 2 · Gas compression", "Operations"),
    ("m_gas", "Module 3 · Gas treatment", "Operations"),
    ("m_water", "Module 4 · Water treatment & injection", "Operations"),
    ("m_chem", "Module 5 · Chemical injection & metering", "Operations"),
    ("power", "Power generation", "Maintenance"),
    ("utilities", "Utilities", "Maintenance"),
    ("flare", "Flare system", "Operations"),
    ("firewater", "Fire water & deluge", "HSE"),
    ("lifesaving", "Lifeboats & muster stations", "HSE"),
    ("cranes", "Cranes & laydown", "Logistics"),
    ("offloading", "Offloading station", "Marine"),
    ("hull", "Hull & cargo tanks", "Integrity"),
    ("pumproom", "Pump room", "Marine"),
    ("acc_ccr", "Central control room", "Operations"),
    ("acc_ops", "Operations office", "Operations"),
    ("acc_mnt", "Maintenance workshop", "Maintenance"),
    ("acc_hse", "HSE office", "HSE"),
    ("acc_mar", "Marine office", "Marine"),
    ("acc_int", "Integrity office", "Integrity"),
    ("acc_log", "Logistics & stores", "Logistics"),
    ("acc_med", "Medical bay", "HSE"),
    ("acc_gal", "Galley & mess", "Logistics"),
    ("acc_heli", "Helideck", "Logistics"),
]

EQUIPMENT_CLASSES = {
    # class_id: (name, discipline, models)
    "TURRET": ("Turret bearing system", "Marine", ["Rotara TB-12"]),
    "SWIVEL": ("Fluid swivel stack", "Mechanical", ["Rotara SW-7", "Helix FS-5"]),
    "RISER": ("Flexible riser system", "Integrity", ["Flexline FR-8"]),
    "WINCH": ("Winch", "Mechanical", ["Ostrand MW-200", "Kalder HW-150"]),
    "SEPARATOR": ("Production separator", "Process Safety", ["Vessel, ASME VIII"]),
    "HEATEX": ("Heat exchanger", "Mechanical", ["Plate type PX", "Shell & tube ST"]),
    "COMPRESSOR": ("Centrifugal gas compressor", "Mechanical", ["Arden C-310", "Kesvik KC-9"]),
    "VESSEL": ("Pressure vessel", "Process Safety", ["Vessel, ASME VIII"]),
    "GASTREAT": ("Gas treatment skid", "Process Safety", ["TEG unit T-4", "Membrane M-2"]),
    "PUMP_HP": ("High pressure injection pump", "Mechanical", ["Brannor WIP-6", "Oriel HP-800"]),
    "PWT": ("Produced water treatment", "Process Safety", ["Hydrocyclone HC-3", "Sulphate removal SR-1"]),
    "CHEMSKID": ("Chemical injection skid", "Process Safety", ["Dosa CI-20"]),
    "METERING": ("Fiscal metering skid", "Instrumentation", ["Metrix FM-4"]),
    "GTG": ("Gas turbine generator", "Electrical", ["Solenne SGT-30", "Varga VG-25"]),
    "EDG": ("Emergency diesel generator", "Electrical", ["Marlow ED-1500"]),
    "UTILITY": ("Utility package", "Mechanical", ["Standard package"]),
    "AIRCOMP": ("Instrument air compressor", "Instrumentation", ["Atlan IA-90", "Kesvik AC-75"]),
    "FLARE": ("Flare tower & tip", "Process Safety", ["Pyron FT-2"]),
    "FWPUMP": ("Fire water pump", "Process Safety", ["Fyrst FP-12", "Aquila DF-10"]),
    "DELUGE": ("Deluge valve skid", "Process Safety", ["Delta DV-6"]),
    "LIFEBOAT": ("Lifeboat & davit", "Marine", ["Nordvik TL-60", "Seacell L-50"]),
    "CRANE": ("Pedestal crane", "Mechanical", ["Halvik HK-40", "Moreno MPC-35"]),
    "HOSEREEL": ("Offloading hose reel", "Marine", ["Trelmar HR-20"]),
    "HULL": ("Hull structure & tanks", "Structural", ["VLCC conversion hull"]),
    "PUMP": ("Cargo / ballast pump", "Mechanical", ["Framnes CP-3", "Shinko-type DP-2"]),
}

# zone, equip_key, tag, name, class
FPSO_EQUIPMENT = [
    ("turret", "TUR", "11-TB-001", "Turret main bearing", "TURRET"),
    ("turret", "SWV", "11-SW-001", "Fluid swivel stack", "SWIVEL"),
    ("turret", "RIS", "11-RS-001", "Production risers", "RISER"),
    ("turret", "MWN", "11-WN-001", "Mooring chain winch", "WINCH"),
    ("m_sep", "SEP1", "20-VA-001", "HP production separator", "SEPARATOR"),
    ("m_sep", "SEP2", "20-VA-002", "LP production separator", "SEPARATOR"),
    ("m_sep", "HTR", "20-HA-001", "Crude oil heater", "HEATEX"),
    ("m_comp", "CMP1", "23-KA-001", "Gas compressor train A", "COMPRESSOR"),
    ("m_comp", "CMP2", "23-KA-002", "Gas compressor train B", "COMPRESSOR"),
    ("m_comp", "SCR", "23-VG-001", "Compressor suction scrubber", "VESSEL"),
    ("m_gas", "DEH", "24-VG-001", "TEG contactor", "GASTREAT"),
    ("m_gas", "MEM", "24-ME-001", "CO2 removal membrane skid", "GASTREAT"),
    ("m_water", "WIP1", "29-PA-001", "Water injection pump A", "PUMP_HP"),
    ("m_water", "WIP2", "29-PA-002", "Water injection pump B", "PUMP_HP"),
    ("m_water", "PWT", "44-CA-001", "Produced water hydrocyclones", "PWT"),
    ("m_water", "SRU", "44-SR-001", "Sulphate removal unit", "PWT"),
    ("m_chem", "CIS", "42-CI-001", "Chemical injection skid", "CHEMSKID"),
    ("m_chem", "MET", "21-FM-001", "Fiscal oil metering skid", "METERING"),
    ("power", "GTG1", "80-GT-001", "Gas turbine generator A", "GTG"),
    ("power", "GTG2", "80-GT-002", "Gas turbine generator B", "GTG"),
    ("power", "GTG3", "80-GT-003", "Gas turbine generator C", "GTG"),
    ("power", "EDG", "80-ED-001", "Emergency diesel generator", "EDG"),
    ("utilities", "CMS", "40-HE-001", "Cooling medium system", "UTILITY"),
    ("utilities", "HMS", "41-HE-001", "Heating medium system", "UTILITY"),
    ("utilities", "IAC", "63-KA-001", "Instrument air compressor", "AIRCOMP"),
    ("utilities", "N2G", "64-NG-001", "Nitrogen generator", "UTILITY"),
    ("utilities", "FWM", "53-FW-001", "Fresh water maker", "UTILITY"),
    ("flare", "FLR", "43-FT-001", "Flare tower and tip", "FLARE"),
    ("flare", "FKO", "43-VA-001", "Flare knock-out drum", "VESSEL"),
    ("firewater", "FWP1", "71-PA-001", "Fire water pump A", "FWPUMP"),
    ("firewater", "FWP2", "71-PA-002", "Fire water pump B", "FWPUMP"),
    ("firewater", "DLG", "71-DV-001", "Deluge valve skid", "DELUGE"),
    ("lifesaving", "LB1", "79-LB-001", "Lifeboat 1 (port)", "LIFEBOAT"),
    ("lifesaving", "LB2", "79-LB-002", "Lifeboat 2 (starboard)", "LIFEBOAT"),
    ("cranes", "CR1", "73-CR-001", "Pedestal crane, port", "CRANE"),
    ("cranes", "CR2", "73-CR-002", "Pedestal crane, starboard", "CRANE"),
    ("cranes", "CR3", "73-CR-003", "Pedestal crane, aft", "CRANE"),
    ("offloading", "HWR", "35-WN-001", "Hawser winch", "WINCH"),
    ("offloading", "HRL", "35-HR-001", "Offloading hose reel", "HOSEREEL"),
    ("hull", "CT", "30-TK-000", "Cargo tanks", "HULL"),
    ("hull", "BT", "31-TK-000", "Ballast tanks", "HULL"),
    ("hull", "STK", "30-TK-090", "Slop tanks", "HULL"),
    ("pumproom", "CPP", "33-PA-001", "Cargo pump", "PUMP"),
    ("pumproom", "BLP", "31-PA-001", "Ballast pump", "PUMP"),
]

FPSO_DEPARTMENTS = {
    "Operations": ["Offshore Installation Manager", "Production Supervisor", "Control Room Operator", "Process Technician", "Process Technician"],
    "Maintenance": ["Maintenance Supervisor", "Mechanical Technician", "E&I Technician", "Rotating Equipment Engineer"],
    "HSE": ["HSE Lead", "HSE Advisor", "Offshore Medic"],
    "Integrity": ["Integrity Engineer", "Inspection Engineer", "Corrosion Technician"],
    "Marine": ["Marine Superintendent", "Ballast Control Operator", "Deck Foreman"],
    "Logistics": ["Logistics Coordinator", "Crane Operator", "Materials Controller", "Helideck Officer"],
}

GBS_ROOMS = [
    # key, name, floor, department
    ("it", "IT Services", 0, "IT Services"),
    ("doc", "Document Control", 0, "Document Control"),
    ("train", "Training & Competence", 0, "Training & Competence"),
    ("finance", "Finance", 1, "Finance"),
    ("proc", "Procurement", 1, "Procurement"),
    ("hr", "HR Services", 1, "HR Services"),
]
GBS_ROLES = {
    "IT Services": ["IT Service Manager", "Systems Analyst", "Service Desk Lead"],
    "Document Control": ["Document Control Lead", "Document Controller", "Records Specialist"],
    "Training & Competence": ["Competence Manager", "Training Coordinator", "Learning Specialist"],
    "Finance": ["Finance Team Lead", "R2R Accountant", "AP Specialist", "Financial Analyst"],
    "Procurement": ["Procurement Lead", "Category Buyer", "Contracts Specialist"],
    "HR Services": ["HR Services Lead", "Payroll Specialist", "Mobilisation Coordinator"],
}

HQ_ROOMS = [
    ("hse", "Group HSE", 0, "Group HSE"),
    ("eng", "Engineering Standards", 0, "Engineering Standards"),
    ("opx", "Operations Excellence", 0, "Operations Excellence"),
    ("b_ams", "Basin Management · Americas South", 1, "Basin Management"),
    ("b_atl", "Basin Management · Atlantic", 1, "Basin Management"),
    ("b_apac", "Basin Management · Asia Pacific", 1, "Basin Management"),
    ("exec", "Executive Office", 2, "Executive Office"),
    ("legal", "Legal & Compliance", 2, "Legal & Compliance"),
    ("audit", "Internal Audit", 2, "Internal Audit"),
]
HQ_ROLES = {
    "Group HSE": ["Group HSE Director", "Process Safety Lead", "Incident Investigation Lead"],
    "Engineering Standards": ["Head of Engineering Standards", "Technical Authority, Mechanical", "Technical Authority, Structural"],
    "Operations Excellence": ["Operations Excellence Manager", "Reliability Lead", "Performance Analyst"],
    "Basin Management": ["Basin Operations Manager", "Basin HSE Manager", "Basin Asset Manager"],
    "Executive Office": ["Chief Operating Officer", "Chief Executive Officer", "Chief Financial Officer"],
    "Legal & Compliance": ["General Counsel", "Compliance Manager", "Legal Counsel"],
    "Internal Audit": ["Head of Internal Audit", "Senior Auditor", "IT Auditor"],
}

DEPT_DISCIPLINE = {
    "Operations": "Operations", "Maintenance": "Mechanical", "HSE": "HSE", "Integrity": "Integrity",
    "Marine": "Marine", "Logistics": "Logistics",
    "IT Services": "IT", "Document Control": "Information Management", "Training & Competence": "Competence",
    "Finance": "Finance", "Procurement": "Procurement", "HR Services": "HR",
    "Group HSE": "HSE", "Engineering Standards": "Engineering", "Operations Excellence": "Operations",
    "Basin Management": "Operations", "Executive Office": "Governance", "Legal & Compliance": "Compliance",
    "Internal Audit": "Governance",
}

# --------------------------------------------------------------------------------------
# Incident templates
# class or zone -> (title, category, actual weights 1..4, potential uplift weights 0..3, root causes)
# --------------------------------------------------------------------------------------

RC_EQUIP = ["Equipment failure", "Maintenance deficiency", "Design deficiency"]
RC_PRACTICE = ["Procedure not followed", "Procedure inadequate", "Training and competence", "Supervision", "Communication"]

INCIDENT_TEMPLATES = {
    "CRANE": [
        ("Rigging bucket fell from crane hook during deck lift", "Dropped object", [88, 10, 2, 0], [10, 25, 45, 20], RC_EQUIP + ["Procedure not followed"]),
        ("Hydraulic hose rupture on crane slewing system", "Asset damage", [75, 20, 5, 0], [30, 45, 25, 0], RC_EQUIP),
        ("Crane boom contacted handrail during lift", "Asset damage", [80, 18, 2, 0], [25, 45, 30, 0], RC_PRACTICE),
        ("Load swung outside planned path during supply vessel lift", "Near miss", [100, 0, 0, 0], [15, 35, 35, 15], RC_PRACTICE),
    ],
    "COMPRESSOR": [
        ("High vibration trip on gas compressor", "Process safety", [70, 25, 5, 0], [30, 40, 30, 0], RC_EQUIP),
        ("Dry gas seal failure with minor gas release", "Process safety", [55, 35, 10, 0], [5, 30, 45, 20], RC_EQUIP),
        ("Lube oil leak on compressor skid", "Environmental", [80, 18, 2, 0], [45, 40, 15, 0], ["Maintenance deficiency", "Equipment failure"]),
    ],
    "GTG": [
        ("Gas turbine trip leading to partial load shed", "Asset damage", [60, 30, 10, 0], [35, 40, 25, 0], RC_EQUIP),
        ("Fuel gas leak detected at turbine enclosure", "Process safety", [60, 30, 10, 0], [5, 30, 45, 20], RC_EQUIP),
        ("Turbine enclosure fire damper failed to close on test", "Process safety", [90, 10, 0, 0], [10, 35, 40, 15], ["Maintenance deficiency", "Equipment failure"]),
    ],
    "PUMP_HP": [
        ("Mechanical seal leak on water injection pump", "Asset damage", [80, 18, 2, 0], [45, 40, 15, 0], RC_EQUIP),
        ("Discharge flange gasket failure on HP pump", "Process safety", [70, 25, 5, 0], [15, 40, 35, 10], RC_EQUIP + ["Procedure not followed"]),
    ],
    "LIFEBOAT": [
        ("Lifeboat release hook opened unexpectedly during drill", "Personal safety", [85, 12, 3, 0], [5, 15, 40, 40], RC_EQUIP + ["Procedure inadequate"]),
        ("Davit winch brake slipped during lifeboat recovery", "Near miss", [100, 0, 0, 0], [10, 30, 40, 20], RC_EQUIP),
    ],
    "FWPUMP": [
        ("Fire water pump failed to start on weekly test", "Process safety", [95, 5, 0, 0], [15, 35, 40, 10], RC_EQUIP),
        ("Diesel day tank low level on fire water pump", "Process safety", [100, 0, 0, 0], [30, 45, 25, 0], RC_PRACTICE),
    ],
    "WINCH": [
        ("Wire rope damage found on winch drum", "Asset damage", [90, 10, 0, 0], [20, 45, 30, 5], ["Maintenance deficiency", "Equipment failure"]),
        ("Winch brake band wear beyond limits", "Near miss", [100, 0, 0, 0], [20, 40, 35, 5], ["Maintenance deficiency"]),
    ],
    "HOSEREEL": [
        ("Offloading hose parted during tandem offloading", "Environmental", [45, 40, 15, 0], [5, 30, 45, 20], RC_EQUIP + ["Communication"]),
        ("Hose reel drive motor overheated", "Asset damage", [85, 15, 0, 0], [40, 45, 15, 0], RC_EQUIP),
    ],
    "SEPARATOR": [
        ("Level control valve stuck, separator high level trip", "Process safety", [75, 20, 5, 0], [20, 40, 30, 10], RC_EQUIP),
        ("Small bore fitting leak on separator instrument line", "Process safety", [70, 25, 5, 0], [10, 35, 40, 15], ["Maintenance deficiency", "Procedure not followed"]),
    ],
    "VESSEL": [
        ("Pressure safety valve found passing", "Process safety", [90, 10, 0, 0], [15, 40, 35, 10], RC_EQUIP),
        ("Corrosion under insulation found on vessel nozzle", "Asset damage", [95, 5, 0, 0], [20, 40, 30, 10], ["Maintenance deficiency", "Design deficiency"]),
    ],
    "GASTREAT": [
        ("TEG carry-over into export gas", "Process safety", [80, 18, 2, 0], [40, 45, 15, 0], RC_EQUIP + RC_PRACTICE[:2]),
        ("Membrane skid isolation valve leak", "Process safety", [70, 25, 5, 0], [15, 40, 35, 10], RC_EQUIP),
    ],
    "PWT": [
        ("Oil in water above discharge limit", "Environmental", [60, 35, 5, 0], [30, 45, 25, 0], RC_EQUIP + ["Procedure not followed"]),
    ],
    "CHEMSKID": [
        ("Chemical spill during tote tank transfer", "Environmental", [70, 25, 5, 0], [30, 45, 25, 0], RC_PRACTICE),
        ("Injection pump diaphragm rupture", "Asset damage", [85, 15, 0, 0], [35, 45, 20, 0], RC_EQUIP),
    ],
    "METERING": [
        ("Meter proving out of tolerance", "Asset damage", [95, 5, 0, 0], [70, 30, 0, 0], RC_EQUIP + ["Procedure inadequate"]),
    ],
    "FLARE": [
        ("Flare tip damage seen during inspection", "Asset damage", [90, 10, 0, 0], [30, 45, 25, 0], ["Equipment failure", "Design deficiency"]),
        ("Black smoke from flare during process upset", "Environmental", [70, 30, 0, 0], [45, 40, 15, 0], RC_PRACTICE[:2] + ["Equipment failure"]),
    ],
    "HULL": [
        ("Pitting corrosion found in ballast tank", "Asset damage", [95, 5, 0, 0], [30, 45, 20, 5], ["Maintenance deficiency", "Design deficiency"]),
        ("Gas detected in cargo tank void space", "Process safety", [80, 15, 5, 0], [10, 30, 40, 20], RC_EQUIP),
    ],
    "PUMP": [
        ("Cargo pump bearing overheated", "Asset damage", [85, 15, 0, 0], [40, 45, 15, 0], RC_EQUIP),
    ],
    "AIRCOMP": [
        ("Instrument air dew point high, valves sluggish", "Process safety", [85, 15, 0, 0], [35, 40, 25, 0], RC_EQUIP),
    ],
    "EDG": [
        ("Emergency generator failed to take load on test", "Process safety", [95, 5, 0, 0], [15, 35, 40, 10], RC_EQUIP),
    ],
    "SWIVEL": [
        ("Swivel seal leak detected", "Process safety", [70, 25, 5, 0], [10, 30, 40, 20], RC_EQUIP),
    ],
    "RISER": [
        ("Riser annulus pressure above limit", "Process safety", [85, 15, 0, 0], [10, 30, 40, 20], RC_EQUIP),
    ],
    "TURRET": [
        ("Turret bearing temperature alarm", "Asset damage", [90, 10, 0, 0], [30, 45, 25, 0], RC_EQUIP),
    ],
    "HEATEX": [
        ("Tube leak on crude heater", "Process safety", [75, 20, 5, 0], [20, 40, 30, 10], RC_EQUIP),
    ],
    "UTILITY": [
        ("Cooling medium pump trip", "Asset damage", [85, 15, 0, 0], [50, 40, 10, 0], RC_EQUIP),
        ("Fresh water maker contamination", "Personal safety", [80, 20, 0, 0], [40, 45, 15, 0], ["Maintenance deficiency", "Procedure not followed"]),
    ],
    "DELUGE": [
        ("Deluge valve failed to open on function test", "Process safety", [95, 5, 0, 0], [10, 30, 40, 20], RC_EQUIP),
    ],
}

# Incidents in accommodation and work areas with no specific equipment
ROOM_INCIDENTS = {
    "acc_gal": [("Hot oil burn to hand in galley", "Personal safety", [55, 40, 5, 0], [50, 40, 10, 0], RC_PRACTICE)],
    "acc_heli": [("Helideck net found damaged before landing", "Near miss", [100, 0, 0, 0], [20, 30, 35, 15], RC_PRACTICE + ["Maintenance deficiency"]),
                 ("Loose item on helideck at helicopter arrival", "Near miss", [100, 0, 0, 0], [10, 30, 40, 20], RC_PRACTICE)],
    "acc_mnt": [("Hand injury using grinder in workshop", "Personal safety", [50, 40, 10, 0], [40, 40, 20, 0], RC_PRACTICE)],
    "acc_ccr": [("Override left active after maintenance", "Process safety", [100, 0, 0, 0], [10, 25, 40, 25], RC_PRACTICE)],
    "acc_log": [("Slip on wet deck near stores", "Personal safety", [60, 35, 5, 0], [55, 35, 10, 0], RC_PRACTICE)],
    "acc_med": [("Expired medicines found in medical bay", "Near miss", [100, 0, 0, 0], [60, 35, 5, 0], RC_PRACTICE)],
}

# Action wording by root cause
ACTIONS_BY_RC = {
    "Equipment failure": [
        "Replace the failed component on {name} and return the removed part for failure analysis",
        "Inspect {name} for the same failure mode and record the findings in CMMS",
        "Review spare part criticality for {name} and update minimum stock levels",
        "Raise a technical query to the OEM on the {model} failure mode",
    ],
    "Maintenance deficiency": [
        "Revise the preventive maintenance routine for {name} to include the missed check",
        "Reduce the inspection interval on {name} until two clean inspections are recorded",
        "Verify that overdue maintenance on {name} has been completed and signed off",
        "Brief maintenance crews on the revised routine for {name}",
    ],
    "Design deficiency": [
        "Raise a management of change to modify {name}",
        "Request a design review from Engineering Standards for {name}",
        "Install temporary protection on {name} until the modification is completed",
    ],
    "Procedure not followed": [
        "Hold a toolbox talk with all crews on the requirements of the work procedure",
        "Carry out a planned task observation of the activity within 30 days",
        "Reinforce stop work authority in the next safety meeting",
    ],
    "Procedure inadequate": [
        "Revise the work procedure to cover the conditions found in the investigation",
        "Add a hold point and supervisor sign-off to the task risk assessment",
        "Issue the revised procedure and confirm crew read-and-sign",
    ],
    "Training and competence": [
        "Complete refresher training for the personnel involved",
        "Add the task to the competence assurance matrix and assess all operators",
    ],
    "Supervision": [
        "Review supervisor span of control for the shift pattern",
        "Introduce a supervisor field verification for high risk tasks",
    ],
    "Communication": [
        "Revise the shift handover checklist to include the open condition",
        "Formalise the communication protocol with the support vessel",
    ],
}
IMMEDIATE_ACTION = "Make the area safe, isolate {name} and preserve evidence for the investigation"

ALERT_APPLICABLE_ACTIONS = [
    "Inspect {name} ({model}) for the condition described in {alert}",
    "Apply the interim measure from {alert} to {name}",
    "Update the maintenance routine for {name} with the lessons from {alert}",
    "Brief the crew on {alert} and record attendance",
]
ALERT_NOT_APPLICABLE = [
    "Equipment on board is a different variant; failure mode not credible.",
    "Inspection completed, condition not present. Records attached.",
    "Modification already implemented during previous campaign.",
    "Task is not performed on this installation.",
    "Procedure on board already contains the control described in the alert.",
]

# Audit / inspection finding templates for FPSOs: (zone or None, discipline, finding, action)
FPSO_FINDINGS = [
    ("cranes", "Mechanical", "Crane load test certificate expired", "Complete load test and update the certificate register"),
    ("cranes", "Logistics", "Lifting accessories register incomplete", "Reconcile the lifting accessories register against physical stock"),
    ("lifesaving", "Marine", "Lifeboat maintenance records incomplete for last quarter", "Complete missing records and verify against OEM requirements"),
    ("firewater", "Process Safety", "Fire water ring main corrosion at several supports", "Assess wall thickness and plan repairs"),
    ("firewater", "HSE", "Deluge nozzle blockage found on function test", "Flush the deluge system and repeat the function test"),
    ("m_sep", "Process Safety", "Safety critical element test overdue", "Complete overdue SCE test and review planning tolerances"),
    ("m_comp", "Mechanical", "Vibration monitoring alarms not reviewed", "Implement a weekly review of condition monitoring alarms"),
    ("m_gas", "Process Safety", "Isolation certificate not attached to permit", "Reinforce permit to work audit checks"),
    ("m_water", "Mechanical", "Pump baseplate bolts found loose", "Torque all baseplate bolts and add to routine"),
    ("m_chem", "HSE", "Safety data sheets out of date at chemical skid", "Replace safety data sheets and review chemical register"),
    ("power", "Electrical", "Arc flash labels missing on switchboard", "Complete arc flash study labelling"),
    ("power", "Electrical", "Generator protection relay settings not verified", "Verify relay settings against the protection study"),
    ("utilities", "Instrumentation", "Gas detectors overdue for calibration", "Calibrate detectors and correct planning data"),
    ("flare", "Process Safety", "Flare ignition system failed on test", "Repair ignition system and retest"),
    ("hull", "Structural", "Coating breakdown in ballast tank", "Plan coating repair in next tank campaign"),
    ("hull", "Structural", "Thickness measurements below renewal criteria in local areas", "Prepare repair plan and submit to class"),
    ("pumproom", "Marine", "Pump room gas detection not functional in one zone", "Repair detector and verify alarm in CCR"),
    ("offloading", "Marine", "Offloading hose test records incomplete", "Complete hose pressure test records"),
    ("turret", "Integrity", "Riser inspection backlog", "Prioritise riser inspection scope"),
    ("acc_ccr", "Operations", "Override register not reviewed at shift handover", "Add override review to handover checklist"),
    ("acc_hse", "HSE", "Emergency drill schedule not met", "Recover drill schedule and report monthly"),
    ("acc_heli", "Logistics", "Helideck lighting fault", "Repair helideck lighting and notify aviation authority"),
    ("acc_med", "HSE", "Medical stock check overdue", "Complete medical stock check"),
    ("acc_gal", "HSE", "Galley hood cleaning overdue", "Clean galley extraction and update schedule"),
    ("acc_mnt", "Mechanical", "Workshop tool inspection tags expired", "Inspect and tag all workshop tools"),
    ("acc_log", "Logistics", "Dangerous goods storage segregation not respected", "Re-organise store according to segregation chart"),
    ("acc_int", "Integrity", "Inspection findings not entered in integrity system", "Enter outstanding findings and close the backlog"),
    ("acc_mar", "Marine", "Stability booklet not updated after modification", "Update stability booklet and submit to class"),
    ("acc_ops", "Operations", "Operating procedures past review date", "Review and reissue overdue procedures"),
]

ROOM_FINDINGS = {
    "IT Services": [("User access reviews not performed for SAP", "Perform quarterly user access review and document approvals"),
                    ("Backup restore test not evidenced", "Run and document a restore test"),
                    ("Privileged accounts without MFA", "Enforce MFA on all privileged accounts")],
    "Document Control": [("Controlled documents past review date", "Issue review reminders and escalate overdue owners"),
                         ("Superseded drawings available on site share", "Archive superseded revisions and restrict access")],
    "Training & Competence": [("Competence records missing for new joiners", "Complete competence assessments for new joiners"),
                              ("Mandatory training compliance below 90%", "Escalate overdue training to line managers")],
    "Finance": [("Vendor master changes approved by requester", "Enforce segregation of duties on vendor master changes"),
                ("Manual journals posted without evidence", "Require supporting evidence before posting manual journals"),
                ("Account reconciliations signed late", "Introduce reconciliation calendar with escalation"),
                ("Duplicate invoice payments identified", "Activate duplicate invoice check and recover payments")],
    "Procurement": [("Purchase orders raised after invoice date", "Report and reduce after-the-fact purchase orders"),
                    ("Single source justifications not documented", "Document single source justifications above threshold"),
                    ("Contract owner not assigned for active contracts", "Assign contract owners and update the register")],
    "HR Services": [("Leavers not removed from payroll on time", "Align leaver process with payroll cut-off"),
                    ("Offshore rotation records not reconciled to timesheets", "Reconcile rotation records monthly")],
    "Group HSE": [("Incident investigation lessons not shared across basins", "Publish quarterly lessons learned digest"),
                  ("HSE KPI definitions inconsistent between basins", "Issue a single KPI definition standard")],
    "Engineering Standards": [("Technical deviations open beyond validity", "Review and renew or close expired deviations"),
                              ("Standard for lifting equipment not aligned with latest industry guidance", "Revise the lifting standard")],
    "Operations Excellence": [("Production loss categorisation inconsistent", "Align loss categories across the fleet"),
                              ("Reliability reviews not held quarterly", "Re-establish quarterly reliability reviews")],
    "Basin Management": [("Basin risk register not reviewed", "Review basin risk register with asset managers"),
                         ("Overdue actions not escalated", "Add overdue action review to monthly basin meeting")],
    "Executive Office": [("Board risk appetite statement not refreshed", "Refresh risk appetite statement for board approval")],
    "Legal & Compliance": [("Anti-bribery training completion below target", "Escalate outstanding anti-bribery training"),
                           ("Third party due diligence not documented for agents", "Complete due diligence files for agents")],
    "Internal Audit": [("Audit plan coverage below target", "Rebalance audit plan for the second half"),
                       ("Agreed management actions not tracked to closure", "Introduce monthly follow-up of agreed actions")],
}

FPSO_SOURCES = [
    # source, events per year, findings per event (min, max), priority weights H/M/L
    ("Internal audit", 2, (4, 8), [20, 55, 25]),
    ("Class survey", 1, (3, 7), [25, 55, 20]),
    ("Regulatory inspection", 1, (2, 6), [35, 50, 15]),
    ("Management walkthrough", 6, (1, 3), [10, 45, 45]),
    ("Risk assessment", 4, (1, 3), [25, 50, 25]),
]
OFFICE_SOURCES = [
    ("Internal audit", 3, (3, 6), [25, 55, 20]),
    ("Control testing", 6, (1, 3), [20, 55, 25]),
    ("Management review", 2, (2, 3), [10, 50, 40]),
    ("External audit", 1, (1, 4), [30, 50, 20]),
]

# Investigation matrix: (actual, potential) -> level
def investigation_level(actual: int, potential: int) -> str:
    matrix = {
        (1, 1): "L1", (1, 2): "L1", (1, 3): "L2", (1, 4): "L3",
        (2, 2): "L2", (2, 3): "L2", (2, 4): "L3",
        (3, 3): "L3", (3, 4): "L4",
        (4, 4): "L4",
    }
    return matrix[(actual, potential)]

LEVEL_RULES = {
    # duration days, actions (min,max), lead unit
    "L1": ((3, 10), (1, 2), "Site"),
    "L2": ((10, 30), (2, 3), "Site"),
    "L3": ((25, 60), (3, 5), "Basin management"),
    "L4": ((45, 90), (4, 7), "Group HSE"),
}
PRIORITY_TARGET = {"High": 30, "Medium": 60, "Low": 90}


# --------------------------------------------------------------------------------------
# Generator
# --------------------------------------------------------------------------------------

class Generator:
    def __init__(self, seed: int, asof: date):
        self.r = random.Random(seed)
        self.asof = asof
        self.basins, self.sites, self.areas, self.classes = [], [], [], []
        self.equipment, self.people = [], []
        self.incidents, self.investigations, self.alerts, self.recipients, self.actions = [], [], [], [], []
        self.people_by = defaultdict(list)          # (site, department) -> [person_id]
        self.equip_by_site = defaultdict(list)      # site -> [equipment rows]
        self.area_lookup = {}                       # (site, key) -> area row
        self.action_seq = defaultdict(int)
        self.incident_seq = defaultdict(int)
        self.alert_seq = defaultdict(int)
        self.used_names = set()
        # Each site has its own closing discipline, so performance differs across the fleet
        self.site_factor = {}

    # ---------- helpers ----------
    def d(self, x: date) -> str:
        return x.isoformat()

    def rand_date(self, a: date, b: date) -> date:
        return a + timedelta(days=self.r.randint(0, max(0, (b - a).days)))

    def weighted(self, items, weights):
        return self.r.choices(items, weights=weights, k=1)[0]

    def person_name(self, pool: str) -> str:
        for _ in range(50):
            first, last = NAMES[pool]
            name = f"{self.r.choice(first)} {self.r.choice(last)}"
            if name not in self.used_names:
                self.used_names.add(name)
                return name
        name = f"{self.r.choice(NAMES[pool][0])} {self.r.choice(NAMES[pool][1])} {len(self.used_names)}"
        self.used_names.add(name)
        return name

    # ---------- structure ----------
    def build_structure(self):
        self.basins = [dict(basin_id=b, name=n, sub_basins=s) for b, n, s in BASINS]
        for cid, (name, disc, _models) in EQUIPMENT_CLASSES.items():
            self.classes.append(dict(class_id=cid, name=name, discipline=disc))

        for (sid, name, stype, basin, sub, country, city, lat, lon, fo, pob, pool) in SITES:
            self.site_factor[sid] = self.r.choice([0.85, 0.95, 1.0, 1.05, 1.15, 1.3, 1.5])
            self.sites.append(dict(site_id=sid, name=name, site_type=stype, basin_id=basin, sub_basin=sub,
                                   country=country, city_or_field=city, lat=lat, lon=lon,
                                   first_oil_year=fo, pob=pob, _pool=pool))
            if stype == "FPSO":
                for key, zname, dept in FPSO_ZONES:
                    self.add_area(sid, key, zname, "zone", None, dept)
                self.build_fpso_equipment(sid, fo)
                self.build_people(sid, pool, FPSO_DEPARTMENTS, expat_share=0.3)
            elif stype == "GBS":
                for key, rname, floor, dept in GBS_ROOMS:
                    self.add_area(sid, key, rname, "room", floor, dept)
                self.build_people(sid, pool, GBS_ROLES, expat_share=0.1)
            else:
                for key, rname, floor, dept in HQ_ROOMS:
                    self.add_area(sid, key, rname, "room", floor, dept)
                self.build_people(sid, pool, HQ_ROLES, expat_share=0.35, basin_split=True)

    def add_area(self, site, key, name, kind, floor, dept):
        row = dict(area_id=f"{site}:{key}", site_id=site, area_key=key, name=name,
                   area_kind=kind, floor=floor, department=dept)
        self.areas.append(row)
        self.area_lookup[(site, key)] = row

    def build_fpso_equipment(self, site, first_oil):
        for zone, key, tag, name, cls in FPSO_EQUIPMENT:
            models = EQUIPMENT_CLASSES[cls][2]
            model = self.r.choice(models)
            row = dict(equipment_id=f"{site}:{key}", site_id=site, area_id=f"{site}:{zone}", equip_key=key,
                       tag=tag, name=name, class_id=cls, model=model,
                       install_year=first_oil if self.r.random() > 0.15 else first_oil + self.r.randint(1, 5))
            self.equipment.append(row)
            self.equip_by_site[site].append(row)

    def build_people(self, site, pool, roles_by_dept, expat_share, basin_split=False):
        for dept, roles in roles_by_dept.items():
            reps = 3 if basin_split and dept == "Basin Management" else 1
            for rep in range(reps):
                for role in roles:
                    p = self.r.choice(EXPAT_POOLS) if self.r.random() < expat_share else pool
                    name = self.person_name(p)
                    pid = f"P{len(self.people) + 1:04d}"
                    email = name.lower().replace(" ", ".")
                    for a, b in (("ł", "l"), ("ś", "s"), ("ń", "n"), ("ż", "z"), ("ź", "z"), ("ą", "a"), ("ę", "e"),
                                 ("ó", "o"), ("í", "i"), ("á", "a"), ("é", "e"), ("ú", "u"), ("ã", "a"), ("ç", "c"),
                                 ("ô", "o"), ("â", "a"), ("ê", "e"), ("ć", "c"), ("ñ", "n")):
                        email = email.replace(a, b)
                    self.people.append(dict(person_id=pid, full_name=name, role=role, site_id=site,
                                            department=dept, email=f"{email}@tidereach.example"))
                    self.people_by[(site, dept)].append(pid)

    def actionee(self, site, dept):
        pool = self.people_by.get((site, dept)) or [p["person_id"] for p in self.people if p["site_id"] == site]
        return self.r.choice(pool)

    # ---------- actions ----------
    def add_action(self, *, source, source_ref, site, area_id, equipment_id, discipline, dept, finding,
                   description, priority, created: date):
        if created > self.asof:
            return None
        year = created.year
        self.action_seq[(site, year)] += 1
        aid = f"{site.replace('GBS-', 'G').replace('HQ-', 'H')}-{str(year)[2:]}-{self.action_seq[(site, year)]:04d}"
        target = PRIORITY_TARGET[priority] + self.r.randint(-7, 14)
        original_due = created + timedelta(days=target)
        due = original_due
        # Time to complete: most on time, a tail runs late
        late_factor = self.weighted([0.6, 0.9, 1.3, 2.0, 3.2, 4.5, 8.0], [22, 30, 20, 13, 8, 4, 3])
        # Improvement trend: later actions close faster
        trend = 1.1 - 0.15 * ((created - START).days / max(1, (self.asof - START).days))
        late_factor *= self.site_factor.get(site, 1.0)
        work_days = max(2, int(target * late_factor * trend + self.r.randint(-5, 5)))
        closed = created + timedelta(days=work_days)
        postponements = 0
        while closed > due and postponements < 3 and self.r.random() < 0.4:
            due = due + timedelta(days=self.r.choice([30, 30, 45, 60]))
            postponements += 1
        status = "Closed"
        if self.r.random() < 0.025:
            status = "Cancelled"
            closed = created + timedelta(days=self.r.randint(5, 60))
        if closed > self.asof:
            closed_out = None
            status = "Overdue" if due < self.asof else "On track"
        else:
            closed_out = self.d(closed)
        self.actions.append(dict(
            action_id=aid, source=source, source_ref=source_ref, site_id=site, area_id=area_id,
            equipment_id=equipment_id, discipline=discipline, owner_department=dept, finding=finding,
            description=description, actionee_id=self.actionee(site, dept), priority=priority,
            created_on=self.d(created), original_due_on=self.d(original_due), due_on=self.d(due),
            postponements=postponements, closed_on=closed_out, status=status))
        return aid

    # ---------- incidents ----------
    def incident_rate(self, site_row, day: date) -> float:
        # Base rate per vessel per year, newer vessels a little higher in their first year,
        # with a gentle fleet-wide improvement over the period
        base = 24
        if site_row["first_oil_year"] and day.year - site_row["first_oil_year"] <= 1:
            base *= 1.4
        progress = (day - START).days / max(1, (self.asof - START).days)
        return base * (1.1 - 0.2 * progress) / 365.0

    def build_incidents(self):
        fpsos = [s for s in self.sites if s["site_type"] == "FPSO"]
        for s in fpsos:
            site = s["site_id"]
            start = max(START, date(s["first_oil_year"], 3, 1)) if s["first_oil_year"] >= 2024 else START
            day = start
            while day <= self.asof - timedelta(days=2):
                if self.r.random() < self.incident_rate(s, day):
                    self.make_incident(s, day)
                day += timedelta(days=1)

    def make_incident(self, s, day: date):
        site = s["site_id"]
        if self.r.random() < 0.82:
            eq = self.r.choice(self.equip_by_site[site])
            templates = INCIDENT_TEMPLATES.get(eq["class_id"])
            if not templates:
                return
            title, cat, aw, pu, rcs = self.r.choice(templates)
            area_id, equipment_id = eq["area_id"], eq["equipment_id"]
            name, model, cls = eq["name"], eq["model"], eq["class_id"]
            area_dept = self.area_lookup[(site, area_id.split(":")[1])]["department"]
            discipline = EQUIPMENT_CLASSES[cls][1]
        else:
            key = self.r.choice(list(ROOM_INCIDENTS))
            title, cat, aw, pu, rcs = self.r.choice(ROOM_INCIDENTS[key])
            area = self.area_lookup[(site, key)]
            area_id, equipment_id = area["area_id"], None
            name, model, cls = area["name"].lower(), "", None
            area_dept = area["department"]
            discipline = DEPT_DISCIPLINE[area_dept]

        actual = self.weighted([1, 2, 3, 4], aw if sum(aw) else [100, 0, 0, 0])
        # Rare major outcomes kept very rare
        if actual == 4 and self.r.random() < 0.7:
            actual = 3
        # Most events carry little extra potential; templates shift the tail
        pu = [pu[0] * 3 + 20, pu[1] * 1.3, pu[2] * 0.8, pu[3] * 0.6]
        potential = min(4, actual + self.weighted([0, 1, 2, 3], pu))
        level = investigation_level(actual, potential)
        rc = self.r.choice(rcs)

        self.incident_seq[(site, day.year)] += 1
        iid = f"INC-{site}-{day.year}-{self.incident_seq[(site, day.year)]:03d}"
        reporter = self.actionee(site, area_dept)
        desc = (f"{title} at {name}. Reported by the {area_dept.lower()} team. "
                f"Actual severity {actual}, potential severity {potential}.")

        dur, n_actions, lead_unit = LEVEL_RULES[level]
        started = day + timedelta(days=self.r.randint(0, 2))
        completed = started + timedelta(days=self.r.randint(*dur))
        if lead_unit == "Site":
            lead = self.actionee(site, "HSE")
        elif lead_unit == "Basin management":
            lead = self.r.choice(self.people_by[("HQ-OSL", "Basin Management")])
        else:
            lead = self.r.choice(self.people_by[("HQ-OSL", "Group HSE")])
        inv_done = completed <= self.asof
        self.investigations.append(dict(
            investigation_id=iid.replace("INC", "INV"), incident_id=iid, level=level, lead_person_id=lead,
            lead_unit=lead_unit, started_on=self.d(started), completed_on=self.d(completed) if inv_done else None,
            root_cause=rc if inv_done else None, status="Completed" if inv_done else "Open"))

        action_ids = []
        # Immediate containment for L3/L4
        if level in ("L3", "L4"):
            a = self.add_action(source="Incident", source_ref=iid, site=site, area_id=area_id, equipment_id=equipment_id,
                                discipline=discipline, dept=area_dept, finding=title,
                                description=IMMEDIATE_ACTION.format(name=name), priority="High", created=day)
            action_ids.append(a)
        if inv_done:
            k = self.r.randint(*n_actions)
            pool = list(ACTIONS_BY_RC.get(rc, [])) + self.r.sample(ACTIONS_BY_RC["Procedure inadequate"], 1)
            self.r.shuffle(pool)
            for text in pool[:k]:
                pr = "High" if potential >= 3 and self.r.random() < 0.6 else self.weighted(["High", "Medium", "Low"], [15, 60, 25])
                a = self.add_action(source="Incident", source_ref=iid, site=site, area_id=area_id,
                                    equipment_id=equipment_id, discipline=discipline, dept=area_dept,
                                    finding=f"{title} (root cause: {rc.lower()})",
                                    description=text.format(name=name, model=model or "equipment"),
                                    priority=pr, created=completed)
                action_ids.append(a)

        self.incidents.append(dict(
            incident_id=iid, site_id=site, area_id=area_id, equipment_id=equipment_id, occurred_on=self.d(day),
            reported_by=reporter, category=cat, title=title, description=desc, actual_severity=actual,
            potential_severity=potential, investigation_level=level, alert_review=int(potential >= 3),
            status="Under investigation", _rc=rc, _cls=cls, _model=model, _actions=action_ids,
            _inv_done=inv_done))

        # Flash alert decision
        if cls and ((potential >= 3 and self.r.random() < 0.55) or (potential == 2 and self.r.random() < 0.02)):
            self.make_alert(self.incidents[-1], day)
        elif not cls and potential >= 3 and self.r.random() < 0.35:
            self.make_alert(self.incidents[-1], day)

    def make_alert(self, inc, day: date):
        issued = day + timedelta(days=self.r.randint(3, 12))
        if issued > self.asof:
            return
        rc, cls, model = inc["_rc"], inc["_cls"], inc["_model"]
        if cls is None or rc in RC_PRACTICE:
            scope = "Practice"
        else:
            scope = "Equipment model" if self.r.random() < 0.85 and len(EQUIPMENT_CLASSES[cls][2]) > 1 else "Equipment class"
        self.alert_seq[issued.year] += 1
        alid = f"FLASH-{issued.year}-{self.alert_seq[issued.year]:03d}"
        origin = inc["site_id"]
        if scope == "Practice":
            title = f"Flash: {inc['title']}"
            summary = (f"An incident on {origin} showed a gap in how this task is carried out ({rc.lower()}). "
                       f"All installations to confirm whether the same practice exists on board.")
        else:
            cname = EQUIPMENT_CLASSES[cls][0].lower()
            title = f"Flash: {inc['title']}" + (f" ({model})" if scope == "Equipment model" else "")
            summary = (f"Failure on a {cname}{' model ' + model if scope == 'Equipment model' else ''} on {origin} "
                       f"({rc.lower()}). Installations with the same equipment to check for the same condition.")
        self.alerts.append(dict(alert_id=alid, incident_id=inc["incident_id"], issued_on=self.d(issued), scope=scope,
                                class_id=cls if scope != "Practice" else None,
                                model=model if scope == "Equipment model" else None, title=title, summary=summary))

        fpsos = [s for s in self.sites if s["site_type"] == "FPSO" and s["site_id"] != origin]
        p_app = {"Equipment model": 0.5, "Equipment class": 0.3, "Practice": 0.3}[scope]
        for s in fpsos:
            site = s["site_id"]
            if s["first_oil_year"] > issued.year:
                continue
            target_eq = None
            if scope != "Practice":
                matches = [e for e in self.equip_by_site[site] if e["class_id"] == cls and
                           (scope == "Equipment class" or e["model"] == model)]
                if not matches:
                    continue
                target_eq = self.r.choice(matches)
            due = issued + timedelta(days=30)
            assessed = issued + timedelta(days=int(self.r.choice([5, 10, 15, 20, 25, 28, 35, 45])) + self.r.randint(0, 4))
            if assessed > self.asof:
                result, assessed_out, just = "Pending", None, None
            else:
                result = "Applicable" if self.r.random() < p_app else "Not applicable"
                assessed_out = self.d(assessed)
                if scope == "Practice":
                    options = ALERT_NOT_APPLICABLE[3:]
                elif scope == "Equipment model":
                    options = ALERT_NOT_APPLICABLE[1:3]
                else:
                    options = ALERT_NOT_APPLICABLE[:3]
                just = None if result == "Applicable" else self.r.choice(options)
            self.recipients.append(dict(alert_id=alid, site_id=site,
                                        equipment_id=target_eq["equipment_id"] if target_eq else None,
                                        due_on=self.d(due), result=result, assessed_on=assessed_out, justification=just))
            if result == "Applicable":
                if target_eq:
                    area_id = target_eq["area_id"]
                    dept = self.area_lookup[(site, area_id.split(":")[1])]["department"]
                    name, mdl, eqid = target_eq["name"], target_eq["model"], target_eq["equipment_id"]
                    disc = EQUIPMENT_CLASSES[cls][1]
                else:
                    origin_area_key = inc["area_id"].split(":")[1]
                    area = self.area_lookup[(site, origin_area_key)]
                    area_id, dept, name, mdl, eqid = area["area_id"], area["department"], area["name"].lower(), "-", None
                    disc = DEPT_DISCIPLINE[dept]
                for text in self.r.sample(ALERT_APPLICABLE_ACTIONS, self.weighted([1, 2], [65, 35])):
                    self.add_action(source="Flash alert", source_ref=alid, site=site, area_id=area_id, equipment_id=eqid,
                                    discipline=disc, dept=dept, finding=title,
                                    description=text.format(name=name, model=mdl, alert=alid),
                                    priority=self.weighted(["High", "Medium"], [55, 45]), created=assessed)

    # ---------- planned sources ----------
    def build_planned_sources(self):
        for s in self.sites:
            site = s["site_id"]
            start = START
            if s["site_type"] == "FPSO" and s["first_oil_year"] >= 2024:
                start = date(s["first_oil_year"], 4, 1)
            sources = FPSO_SOURCES if s["site_type"] == "FPSO" else OFFICE_SOURCES
            for source, per_year, (fmin, fmax), pw in sources:
                n_events = int(per_year * ((self.asof - start).days / 365.0))
                for e in range(n_events):
                    when = start + timedelta(days=int((e + self.r.random()) * 365.0 / per_year))
                    if when > self.asof:
                        continue
                    ref = f"{self.source_code(source)}-{site}-{when.strftime('%Y%m')}"
                    for _ in range(self.r.randint(fmin, fmax)):
                        pr = self.weighted(["High", "Medium", "Low"], pw)
                        if s["site_type"] == "FPSO":
                            zone, disc, finding, act = self.r.choice(FPSO_FINDINGS)
                            area = self.area_lookup[(site, zone)]
                            eqs = [e for e in self.equip_by_site[site] if e["area_id"] == area["area_id"]]
                            eq = self.r.choice(eqs) if eqs and self.r.random() < 0.6 else None
                            self.add_action(source=source, source_ref=ref, site=site, area_id=area["area_id"],
                                            equipment_id=eq["equipment_id"] if eq else None, discipline=disc,
                                            dept=area["department"], finding=finding, description=act, priority=pr,
                                            created=when + timedelta(days=self.r.randint(0, 6)))
                        else:
                            rooms = GBS_ROOMS if s["site_type"] == "GBS" else HQ_ROOMS
                            key, rname, floor, dept = self.r.choice(rooms)
                            finding, act = self.r.choice(ROOM_FINDINGS[dept])
                            area = self.area_lookup[(site, key)]
                            self.add_action(source=source, source_ref=ref, site=site, area_id=area["area_id"],
                                            equipment_id=None, discipline=DEPT_DISCIPLINE[dept], dept=dept,
                                            finding=finding, description=act, priority=pr,
                                            created=when + timedelta(days=self.r.randint(0, 10)))

    @staticmethod
    def source_code(source):
        return {"Internal audit": "IA", "Class survey": "CS", "Regulatory inspection": "RI",
                "Management walkthrough": "MW", "Risk assessment": "RA", "Control testing": "CT",
                "Management review": "MR", "External audit": "EA"}[source]

    # ---------- finalise ----------
    def finalise_incidents(self):
        status_by_id = {a["action_id"]: a["status"] for a in self.actions}
        for inc in self.incidents:
            if not inc["_inv_done"]:
                inc["status"] = "Under investigation"
            elif any(status_by_id.get(a) in ("On track", "Overdue") for a in inc["_actions"] if a):
                inc["status"] = "Actions in progress"
            else:
                inc["status"] = "Closed"

    def run(self):
        self.build_structure()
        self.build_incidents()
        self.build_planned_sources()
        self.finalise_incidents()
        self.actions.sort(key=lambda a: (a["created_on"], a["action_id"]))
        return self


# --------------------------------------------------------------------------------------
# Writers
# --------------------------------------------------------------------------------------

def clean(rows):
    return [{k: v for k, v in r.items() if not k.startswith("_")} for r in rows]


def write_sqlite(g: Generator, path: Path):
    if path.exists():
        path.unlink()
    con = sqlite3.connect(path)
    con.executescript((DATA / "schema.sql").read_text(encoding="utf-8"))
    tables = [("basin", g.basins), ("site", g.sites), ("area", g.areas), ("equipment_class", g.classes),
              ("equipment", g.equipment), ("person", g.people), ("incident", g.incidents),
              ("investigation", g.investigations), ("alert", g.alerts), ("alert_recipient", g.recipients),
              ("action", g.actions)]
    for name, rows in tables:
        rows = clean(rows)
        if not rows:
            continue
        cols = list(rows[0].keys())
        con.executemany(f"INSERT INTO {name} ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})",
                        [tuple(r[c] for c in cols) for r in rows])
    con.commit()
    con.close()
    return tables


def write_csv(tables, folder: Path):
    folder.mkdir(parents=True, exist_ok=True)
    for name, rows in tables:
        rows = clean(rows)
        with open(folder / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)


def write_web_json(g: Generator, path: Path):
    """Compact, column-oriented export for the browser."""
    path.parent.mkdir(parents=True, exist_ok=True)
    people = {p["person_id"]: [p["full_name"], p["role"], p["department"]] for p in g.people}

    def cols(rows, keys):
        return {"cols": keys, "rows": [[r[k] for k in keys] for r in rows]}

    out = {
        "meta": {"company": "Tidereach Offshore", "asof": g.asof.isoformat(), "start": START.isoformat(),
                 "generated_with_seed": True},
        "basins": clean(g.basins),
        "sites": clean(g.sites),
        "areas": cols(g.areas, ["area_id", "site_id", "area_key", "name", "area_kind", "floor", "department"]),
        "classes": {c["class_id"]: [c["name"], c["discipline"]] for c in g.classes},
        "equipment": cols(g.equipment, ["equipment_id", "site_id", "area_id", "equip_key", "tag", "name", "class_id", "model"]),
        "people": people,
        "incidents": cols(clean(g.incidents), ["incident_id", "site_id", "area_id", "equipment_id", "occurred_on",
                                               "category", "title", "actual_severity", "potential_severity",
                                               "investigation_level", "status", "reported_by"]),
        "investigations": cols(g.investigations, ["incident_id", "level", "lead_person_id", "lead_unit", "started_on",
                                                  "completed_on", "root_cause", "status"]),
        "alerts": cols(g.alerts, ["alert_id", "incident_id", "issued_on", "scope", "class_id", "model", "title", "summary"]),
        "recipients": cols(g.recipients, ["alert_id", "site_id", "equipment_id", "due_on", "result", "assessed_on",
                                          "justification"]),
        "actions": cols(g.actions, ["action_id", "source", "source_ref", "site_id", "area_id", "equipment_id",
                                    "discipline", "owner_department", "finding", "description", "actionee_id",
                                    "priority", "created_on", "original_due_on", "due_on", "postponements",
                                    "closed_on", "status"]),
    }
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--asof", type=str, default="2026-12-18")
    args = ap.parse_args()
    g = Generator(args.seed, date.fromisoformat(args.asof)).run()
    tables = write_sqlite(g, DATA / "tidereach.db")
    write_csv(tables, DATA / "csv")
    write_web_json(g, WEB_DATA / "atlas.json")

    status = defaultdict(int)
    for a in g.actions:
        status[a["status"]] += 1
    print(f"sites {len(g.sites)} | equipment {len(g.equipment)} | people {len(g.people)}")
    print(f"incidents {len(g.incidents)} | alerts {len(g.alerts)} | recipients {len(g.recipients)}")
    print(f"actions {len(g.actions)} | " + ", ".join(f"{k} {v}" for k, v in sorted(status.items())))


if __name__ == "__main__":
    main()
