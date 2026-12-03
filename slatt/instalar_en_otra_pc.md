# Llevar Slatt a otra PC

## 1. Lo que hay que instalar (una sola vez)

- **Git**: https://git-scm.com/download/win
- **Node.js 22 o más nuevo**: https://nodejs.org

## 2. Bajar el código

```
git clone https://github.com/barpe777/slatt.git
cd slatt
```

`iniciar-slatt.bat` instala lo que falta y levanta el sistema en http://localhost:3000/public/login.html.

MongoDB va en `slatt\mongodb\bin`, y esa carpeta no está en el repositorio. Si no se descarga sola al iniciar, copiá esa carpeta desde la PC que ya lo tiene.

## 3. Pasar los datos (artículos, usuarios, clientes, ventas, fotos)

Los datos no están en GitHub, porque tienen información de clientes y usuarios.

En la PC que ya tiene todo, con Slatt prendido:

```
node slatt/respaldo.js exportar C:\ruta\a\un\lugar\privado\respaldo
```

Además hay que copiar la carpeta `api\uploads`, que tiene las fotos de los artículos.

En la PC nueva:

1. Iniciá Slatt una vez y cerralo.
2. Volvé a prenderlo.
3. Con Slatt prendido, cargá los datos:

```
node slatt/respaldo.js importar C:\ruta\al\respaldo
```

4. Copiá `uploads` a `api\uploads`.
5. Reiniciá Slatt.

Se entra con los mismos usuarios y contraseñas.

**Ojo:** `importar` reemplaza todo lo que haya en la base de esa PC.

## Importante

Si usás las dos PC, los datos de cada una van por separado. Lo que vendas en una no aparece en la otra.

Para que el local trabaje con una sola base, más adelante hay que poner el sistema en un servidor o en una PC fija a la que se conecten las demás.
