# La galería "Todo el año, sobre ruedas" de EPA.
#  - 30/11/2026 (1): a pedido de las profes salen cuatro fotos (las g02, g03, g07 y g12 de la primera versión) y
#    entran las nueve que mandaron (C:\epa-gala\material\fotos-2026-11-30\nueva-01..09.jpeg): 22 fotos.
#  - 30/11/2026 (2): entran 18 más (C:\epa-gala\material\fotos-2026-11-30b\n01..n18.jpg): 40 fotos, en dos filas
#    de 20. Arriba torneos, equipos y diplomas; abajo entrenamientos, festejos y las más chiquitas.
#
# Las de la primera versión se toman de la copia en C:\epa-gala\material\galeria-anterior\ (la arma este
# mismo programa la primera vez, antes de pisar la carpeta). Cada foto sale en 600x800 (la tarjeta) y en
# ancho 1066 (la que se ve grande), en 3:4. Una foto apaisada no se recorta (se perdería a la patinadora):
# va entera, con el fondo difuminado arriba y abajo; una muy angosta, entera con el fondo a los costados.
#
#   python herramientas/galeria-epa.py
# Después, en index.html la galería va con ?v=4 (para que el celular no muestre las viejas) y totalFotos = 40.
import shutil
from pathlib import Path
from PIL import Image, ImageFilter, ImageOps, ImageEnhance

GAL = Path(__file__).resolve().parent.parent / "temas" / "epa" / "assets" / "galeria"
ANTES = Path(r"C:\epa-gala\material\galeria-anterior")
NUEVAS = Path(r"C:\epa-gala\material\fotos-2026-11-30")   # nueva-01..09.jpeg
NUEVAS2 = Path(r"C:\epa-gala\material\fotos-2026-11-30b")  # n01..n18.jpg

# El orden de las 40: fila de arriba (torneos, equipos, diplomas) y fila de abajo (entrenamientos, festejos,
# las más chiquitas). Las de cada tanda, intercaladas para que no queden todas juntas. Las cinco de las nenas en
# fila en la cancha de afuera van cada cuatro (3, 7, 11, 15, 19 de la fila de abajo): n08 y n14 son otra toma del
# mismo momento que nueva-07 y nueva-06, y así quedan lejos.
ORDEN = [
    "g01", "n13", "nueva-03", "n04", "g04", "n05", "nueva-09", "n18", "g05", "n12",
    "nueva-04", "n09", "g06", "n17", "nueva-08", "n03", "g08", "n01", "g17", "nueva-02",
    "g09", "n02", "nueva-06", "n10", "g10", "nueva-01", "n08", "g11", "n16", "g13",
    "n07", "n06", "nueva-05", "n15", "n14", "g14", "n11", "g15", "nueva-07", "g16",
]
assert len(ORDEN) == len(set(ORDEN)) == 40

if not ANTES.exists():
    ANTES.mkdir(parents=True)
    for f in GAL.glob("g*.webp"):
        shutil.copy2(f, ANTES / f.name)
    print(f"Copia de la galería anterior en {ANTES}")


def tres_cuartos(im: Image.Image) -> Image.Image:
    """La foto en 3:4. Vertical: se centra. Apaisada: entera, con el fondo difuminado arriba y abajo.
    Muy angosta (como una captura del celular): entera, con el fondo difuminado a los costados."""
    w, h = im.size
    fondo = lambda: ImageEnhance.Brightness(ImageOps.fit(im, (900, 1200), Image.LANCZOS).filter(ImageFilter.GaussianBlur(40))).enhance(0.55)
    if w / h < 0.55:  # recortarla a 3:4 cortaría las cabezas o los patines
        base = fondo()
        frente = im.resize((round(1200 * w / h), 1200), Image.LANCZOS)
        base.paste(frente, ((900 - frente.width) // 2, 0))
        return base
    if w / h <= 0.8:  # ya es vertical (o casi): se recorta al centro
        return ImageOps.fit(im, (900, 1200), Image.LANCZOS)
    base = fondo()
    frente = im.resize((900, round(900 * h / w)), Image.LANCZOS)
    base.paste(frente, (0, (1200 - frente.height) // 2))
    return base


salida = GAL.parent / "galeria-nueva"
if salida.exists():
    shutil.rmtree(salida)
salida.mkdir()
for n, cual in enumerate(ORDEN, start=1):
    nombre = f"g{n:02d}"
    if cual.startswith("g"):
        shutil.copy2(ANTES / f"{cual}-600.webp", salida / f"{nombre}-600.webp")
        shutil.copy2(ANTES / f"{cual}-1200.webp", salida / f"{nombre}-1200.webp")
    else:
        origen = NUEVAS / f"{cual}.jpeg" if cual.startswith("nueva") else NUEVAS2 / f"{cual}.jpg"
        im = ImageOps.exif_transpose(Image.open(origen)).convert("RGB")
        if cual == "nueva-09":  # la patinadora arrodillada: de la mano al patín, sin el techo
            im = im.crop((150, 300, 1190, 1000))
        base = tres_cuartos(im)
        base.resize((600, 800), Image.LANCZOS).save(salida / f"{nombre}-600.webp", quality=82, method=6)
        ancho = min(1066, base.width if base.width >= 1066 else 1066)
        base.resize((ancho, round(ancho * 4 / 3)), Image.LANCZOS).save(salida / f"{nombre}-1200.webp", quality=84, method=6)
    print(f"{nombre} <- {cual}")

shutil.rmtree(GAL)
salida.rename(GAL)
print(f"Galería: {len(ORDEN)} fotos")
