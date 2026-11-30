# La galería "Todo el año, sobre ruedas" de EPA, rearmada el 30/11/2026 a pedido de las profes:
# salen cuatro fotos (las g02, g03, g07 y g12 de la primera versión) y entran las nueve que mandaron
# (C:\epa-gala\material\fotos-2026-11-30\nueva-01..09.jpeg). Quedan 22, en dos filas de 11.
#
# Las de la primera versión se toman de la copia en C:\epa-gala\material\galeria-anterior\ (la arma este
# mismo programa la primera vez, antes de pisar la carpeta). Cada foto sale en 600x800 (la tarjeta) y en
# ancho 1066 (la que se ve grande), en 3:4. Una foto apaisada no se recorta (se perdería a la patinadora):
# va entera, con el fondo difuminado arriba y abajo.
#
#   python herramientas/galeria-epa.py
# Después, en index.html la galería va con ?v=3 (para que el celular no muestre las viejas).
import shutil
from pathlib import Path
from PIL import Image, ImageFilter, ImageOps, ImageEnhance

GAL = Path(__file__).resolve().parent.parent / "temas" / "epa" / "assets" / "galeria"
ANTES = Path(r"C:\epa-gala\material\galeria-anterior")
NUEVAS = Path(r"C:\epa-gala\material\fotos-2026-11-30")

# El orden de las 22: fila de arriba (torneos y equipos) y fila de abajo (entrenamientos, festejos, las
# más chiquitas). Las nuevas, intercaladas para que no queden todas juntas.
ORDEN = [
    "g01", "nueva-03", "g04", "nueva-09", "g05", "nueva-04", "g06", "nueva-08", "g08", "g17", "nueva-02",
    "g09", "nueva-06", "g10", "nueva-01", "g11", "nueva-05", "g13", "nueva-07", "g14", "g15", "g16",
]

if not ANTES.exists():
    ANTES.mkdir(parents=True)
    for f in GAL.glob("g*.webp"):
        shutil.copy2(f, ANTES / f.name)
    print(f"Copia de la galería anterior en {ANTES}")


def tres_cuartos(im: Image.Image) -> Image.Image:
    """La foto en 3:4. Vertical: se centra. Apaisada: entera, con el fondo difuminado arriba y abajo."""
    w, h = im.size
    if w / h <= 0.8:  # ya es vertical (o casi): se recorta al centro
        return ImageOps.fit(im, (900, 1200), Image.LANCZOS)
    fondo = ImageOps.fit(im, (900, 1200), Image.LANCZOS).filter(ImageFilter.GaussianBlur(40))
    fondo = ImageEnhance.Brightness(fondo).enhance(0.55)
    frente = im.resize((900, round(900 * h / w)), Image.LANCZOS)
    fondo.paste(frente, (0, (1200 - frente.height) // 2))
    return fondo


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
        im = ImageOps.exif_transpose(Image.open(NUEVAS / f"{cual}.jpeg")).convert("RGB")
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
