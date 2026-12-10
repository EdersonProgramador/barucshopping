"""Cadastro dos 10 produtos do Dropi Nacional na BarucShopping (produção).

Uso: python3 registrar-10-produtos.py
- Faz login admin, cria categorias que faltam, cadastra os 10 produtos como
  rascunho (isActive=false), publica e verifica a vitrine.
- Tolera a oscilação da API: cada chamada tenta de novo por até ~2,5 min
  quando a rota responde 404 ou a conexão falha; renova o token se der 401.
- Idempotente: pula produtos cujo supplierSku já existe na loja.
- Prazo total: 14 minutos; imprime RESUMO no fim.
"""
import json, time, urllib.request, urllib.error, sys

API = "https://barucshopping-api.vercel.app"
SUPPLIER_ID = "cmxgiiybv0000l7070k895i5q"
DEADLINE = time.time() + 14 * 60
TOKEN = {"value": None}

def log(*a):
    print(*a, flush=True)

def login():
    for _ in range(4):
        if time.time() > DEADLINE:
            return False
        try:
            req = urllib.request.Request(API + "/api/auth/login", method="POST",
                data=json.dumps({"email": "admin@barucshopping.dev", "password": "Admin@123"}).encode(),
                headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=15) as r:
                d = json.loads(r.read() or b"{}")
                if d.get("accessToken"):
                    TOKEN["value"] = d["accessToken"]
                    return True
        except Exception:
            time.sleep(6)
    return False

def call(method, path, body=None, tries=25):
    for _ in range(tries):
        if time.time() > DEADLINE:
            return None, {"error": "deadline"}
        try:
            headers = {"Content-Type": "application/json"}
            if TOKEN["value"]:
                headers["Authorization"] = f"Bearer {TOKEN['value']}"
            req = urllib.request.Request(API + path, method=method,
                data=json.dumps(body).encode() if body is not None else None,
                headers=headers)
            with urllib.request.urlopen(req, timeout=15) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            if e.code == 401:
                if login():
                    continue
                return 401, {}
            if e.code == 404:
                time.sleep(6)
                continue
            try:
                return e.code, json.loads(e.read() or b"{}")
            except Exception:
                return e.code, {}
        except Exception:
            time.sleep(6)
    return None, {"error": "retries esgotadas"}

def as_list(d):
    if isinstance(d, list):
        return d
    if isinstance(d, dict):
        return d.get("data", d.get("products", []))
    return []

PRODUCTS = [
    {"n": 1, "title": "Body Splash Hidrabene Iconic Fame 50ml",
     "description": "Body splash Hidrabene Iconic Fame, frasco de 50 ml. Fragrância para uso diário. Entrega estimada em 5 a 15 dias úteis.",
     "price": 2290, "costPrice": 1117, "stock": 2, "supplierSku": "61605",
     "brand": "Hidrabene", "size": "50 ml", "cat": "Beleza e Saúde", "tags": ["beleza", "body splash", "hidrabene"],
     "images": ["https://hidrabene.com.br/cdn/shop/files/OB_body_splash_50ml.png?v=1784244326&width=400",
                "https://hidrabene.com.br/cdn/shop/files/hidrabene-body-splash-fame_04_b7d256a9-75a4-4110-8c4a-cfd2a358a381.jpg?v=1773348959"]},
    {"n": 2, "title": "Perfume Club De Nuit Intense Man Armaf EDT 105ml",
     "description": "Perfume masculino Armaf Club De Nuit Intense Man, Eau de Toilette, frasco de 105 ml. Entrega estimada em 5 a 15 dias úteis.",
     "price": 49990, "costPrice": 24990, "stock": 1189, "supplierSku": "Club_nuit105",
     "brand": "Armaf", "size": "105 ml", "cat": "Perfumes", "tags": ["perfume", "masculino", "armaf"],
     "images": ["https://www.armaf.ae/cdn/shop/products/Q-106DCLUBDENUITINTENSE_M_FIF_1200x1200.jpg?v=1642057542",
                "https://media.falabella.com/falabellaCL/113334802_01/public"]},
    {"n": 4, "title": "Sérum Facial Creamy Vitamina C 30g",
     "description": "Sérum facial Creamy com vitamina C, 30 g, para rotina de skincare. Entrega estimada em 5 a 15 dias úteis.",
     "price": 21390, "costPrice": 10696, "stock": 1, "supplierSku": "61126",
     "brand": "Creamy", "size": "30 g", "cat": "Beleza e Saúde", "tags": ["beleza", "skincare", "vitamina c"],
     "images": ["https://d16oedezm6qviu.cloudfront.net/Custom/Content/Products/97/68/97686_170211-0-serum-facial-creamy-skincare-vitamina-c-30g_l1_638890033356944130.webp",
                "https://cdn.dooca.store/151540/products/ms48i7wisdmjkcu7izxwyt4wkgsqolwqxfoi_620x620+fill_ffffff.png?v=1726242838&webp=0"]},
    {"n": 6, "title": "Creatina Monohidratada Micronizada 100% Pura 300g FTW",
     "description": "Creatina monohidratada micronizada 100% pura FTW, pote de 300 g. Entrega estimada em 5 a 15 dias úteis.",
     "price": 8490, "costPrice": 4200, "stock": 19, "supplierSku": "740617266584",
     "brand": "FTW", "size": "300 g", "cat": "Suplementos", "tags": ["suplemento", "creatina", "fitness"],
     "images": ["https://ftw.com.br/cdn/shop/files/WhatsApp_Image_2026-10-15_at_17.37.24.jpg?v=1792096661&width=1122"]},
    {"n": 7, "title": "Fone de Ouvido Bluetooth 5.0 AirDots Pro TWS com Estojo Carregador",
     "description": "Fone de ouvido Bluetooth 5.0 AirDots Pro TWS com estojo carregador portátil, cor preta. Entrega estimada em 5 a 15 dias úteis.",
     "price": 6990, "costPrice": 3490, "stock": 1500, "supplierSku": "6934177716874",
     "brand": None, "size": None, "cat": "Eletrônicos", "tags": ["fone", "bluetooth", "tws"],
     "images": ["https://http2.mlstatic.com/D_NQ_NP_867737-MLB78775822774_092024-O.webp",
                "https://down-br.img.susercontent.com/file/sg-11134201-7rcc3-lso7wbhzu39602"]},
    {"n": 8, "title": "Smartwatch Brave Wearzone GPS Strava Bateria 10 Dias",
     "description": "Smartwatch Brave Wearzone com GPS, Strava, bateria de até 10 dias e resistência à água de 50 m. Entrega estimada em 5 a 15 dias úteis.",
     "price": 59990, "costPrice": 29990, "stock": 1000, "supplierSku": "WZ-BRAVE",
     "brand": "Wearzone", "size": None, "cat": "Eletrônicos", "tags": ["smartwatch", "wearzone", "esporte"],
     "images": ["https://wearzonebrasil.com.br/cdn/shop/files/8.png?v=1744054971&width=1000",
                "https://acdn-us.mitiendanube.com/stores/007/341/745/products/1-0bce5c92a4b9e5721117869742270030-480-0.webp"]},
    {"n": 9, "title": "Air Fryer Cairo Preta 4,8L 220V Fritadeira sem Óleo",
     "description": "Air fryer Cairo preta, 4,8 litros, fritadeira elétrica sem óleo. Atenção: modelo 220V — confira a voltagem da sua região antes de comprar. Entrega estimada em 5 a 15 dias úteis.",
     "price": 44990, "costPrice": 22490, "stock": 1548, "supplierSku": "58252394119",
     "brand": "Cairo", "size": "4,8 L", "cat": "Casa e Cozinha", "tags": ["air fryer", "cozinha", "fritadeira"],
     "images": ["https://http2.mlstatic.com/D_NQ_NP_869803-MLA84550841642_052025-O.webp"]},
    {"n": 10, "title": "Tênis Caminhada Confortável Preto Slip On Unissex",
     "description": "Tênis de caminhada confortável, preto, modelo slip on unissex. Tamanhos do 34 ao 44 (consulte a disponibilidade do seu tamanho). Entrega estimada em 5 a 15 dias úteis.",
     "price": 11990, "costPrice": 5994, "stock": 7, "supplierSku": "YTH25001PRET",
     "brand": None, "size": "34 ao 44", "cat": "Calçados", "tags": ["tênis", "caminhada", "calçado"],
     "images": ["https://sinaily.com/cdn/shop/files/slip-on-black-04_1a6e6e41-d597-4462-99d7-2e983838781a.png?v=1786575004&width=1254",
                "https://static.netshoes.com.br/produtos/tenis-slip-on-unissex-caminhada-treino-dia-a-dia-macio-confortavel-calce-facil-solado-borracha/06/L6J-0363-006/L6J-0363-006_zoom5.jpg?ts=1696029736&ims=544x"]},
    {"n": 12, "title": "Headset Gamer Sniper 7.1 USB Iluminação RGB Fantech HG16",
     "description": "Headset gamer Fantech HG16 Sniper 7.1 com iluminação RGB e conexão USB. Entrega estimada em 5 a 15 dias úteis.",
     "price": 37490, "costPrice": 18700, "stock": 11, "supplierSku": "2697721",
     "brand": "Fantech", "size": None, "cat": "Eletrônicos", "tags": ["headset", "gamer", "fantech"],
     "images": ["https://www.makotekcomputers.com/cdn/shop/files/FANTECH-HG16-SNIPER-7_1-GAMING-HEADSET-BLACK-RGB-ILLUMINATION-40MM-USB-PLUG-TYPE-2M-CABLE-LENGTH-MEDIUM-SIZE-AROUND-EAR-6-MONTHS-WARRANTY-HEADSET.png?v=1721263890&width=535",
                "https://cdn11.bigcommerce.com/s-sp9oc95xrw/images/stencil/608x608/products/8331/45992/fantech-hg16-sniper-71-gaming-headset__62945.1665384944.jpg?c=2"]},
    {"n": 13, "title": "Cama para Cachorro Retangular Pet Azul Losango Tamanho M",
     "description": "Cama retangular para cachorro ou gato, Luppet, estampa azul em losango, tamanho M (50 cm x 40 cm). Entrega estimada em 5 a 15 dias úteis.",
     "price": 16790, "costPrice": 8394, "stock": 1000, "supplierSku": "DSP9021-03M",
     "brand": "Luppet", "size": "M (50cm x 40cm)", "cat": "Pet", "tags": ["pet", "cama", "cachorro"],
     "images": ["https://images.tcdn.com.br/img/img_prod/658746/cama_retangular_para_cachorro_ou_gato_luppet_azul_geometrico_853_2_270f1621f361050165013099898f7e0d_20230119100635.jpg",
                "https://cdn.awsli.com.br/2500x2500/2367/2367501/produto/344915521/produto-172806861667003c0865ea3-nl68g8m1p3.jpg"]},
]

log("INICIO registro 10 produtos")
ok = False
while time.time() < DEADLINE and not ok:
    ok = login()
    if not ok:
        time.sleep(6)
log("login:", "OK" if ok else "FALHOU")
if not ok:
    log("RESUMO: login nao obtido; nada cadastrado")
    sys.exit(1)

status, cats = call("GET", "/api/categories")
catmap = {c["name"]: c["id"] for c in as_list(cats)}
log("categorias existentes:", sorted(catmap.keys()))
for name in ["Suplementos", "Eletrônicos", "Casa e Cozinha", "Calçados", "Pet"]:
    if name not in catmap:
        s, c = call("POST", "/api/categories", body={"name": name})
        if isinstance(c, dict) and c.get("id"):
            catmap[name] = c["id"]
            log("categoria criada:", name, c["id"])
        else:
            log("FALHA criar categoria:", name, s, c)
status, cats = call("GET", "/api/categories")
catmap = {c["name"]: c["id"] for c in as_list(cats)}
log("categorias finais:", sorted(catmap.keys()))

status, admin = call("GET", "/api/products/admin/all?limit=60")
existing = {p.get("supplierSku") for p in as_list(admin)}
log("produtos ja na loja (admin):", len(as_list(admin)), "| SKUs Dropi existentes:", sorted(x for x in existing if x))

created = []
skipped = []
failed = []
for p in PRODUCTS:
    if p["supplierSku"] in existing:
        skipped.append(p["n"])
        log(f"#{p['n']} {p['title'][:40]}: JA EXISTIA, pulado")
        continue
    body = {"title": p["title"], "description": p["description"], "price": p["price"],
            "discount": 0, "images": p["images"], "categoryId": catmap.get(p["cat"]),
            "stock": p["stock"], "tags": p["tags"], "isFeatured": False, "isActive": False,
            "supplierId": SUPPLIER_ID, "supplierSku": p["supplierSku"], "costPrice": p["costPrice"],
            "dropshipEnabled": True, "brand": p["brand"], "size": p["size"],
            "deliveryDaysMin": 5, "deliveryDaysMax": 15}
    s, r = call("POST", "/api/products", body=body)
    if s == 201 and isinstance(r, dict) and r.get("id"):
        created.append((p["n"], r["id"], p["title"]))
        log(f"#{p['n']} CRIADO rascunho: {r['id']} {p['title'][:50]}")
    else:
        failed.append((p["n"], s, r))
        log(f"#{p['n']} FALHOU: status={s} resp={str(r)[:300]}")

published = []
for n, pid, title in created:
    s, r = call("PATCH", f"/api/products/{pid}", body={"isActive": True})
    if s in (200, 201):
        published.append((n, pid))
        log(f"#{n} PUBLICADO: {pid}")
    else:
        log(f"#{n} FALHA publicar: status={s} resp={str(r)[:200]}")

status, pub = call("GET", "/api/products?limit=60")
plist = as_list(pub)
log("verificacao publica: total=", len(plist))
for p in plist:
    log(" -", p.get("title"), "| R$", p.get("price", 0) / 100, "| ativo:", p.get("isActive"), "| estoque:", p.get("stock"))

log("RESUMO: criados=", len(created), "publicados=", len(published), "pulados=", skipped, "falhas=", [(n, s) for n, s, _ in failed])
