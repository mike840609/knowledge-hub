# Third-party notices

Knowledge Hub is released under the [MIT License](LICENSE). Its dependencies keep their own licenses, which each package carries in its folder under `node_modules`. This file records a library whose license asks for more than that.

## libheif-js 1.23.7

| | |
| --- | --- |
| License | [GNU Lesser General Public License, version 3](https://www.gnu.org/licenses/lgpl-3.0.html) |
| What it is | [libheif-js](https://github.com/catdad-experiments/libheif-js), a WebAssembly build of [libheif](https://github.com/strukturag/libheif) with the HEVC decoder [libde265](https://github.com/strukturag/libde265), both under the same license |
| What it does here | Converts HEIC photos in the browser when the browser cannot read them itself ([design](docs/superpowers/specs/2027-01-01-image-upload-design.md#heic)) |
| Source code | The repositories above. `package-lock.json` pins the exact package |
| License texts | `LICENSE` and `libheif-wasm/LICENSE` in the package |

The library is used unmodified. A build copies two files of the package, `libheif-wasm/libheif.js` and `libheif-wasm/libheif.wasm`, to `/_next/static/media/`, where a browser loads them at run time. (The build shortens the names and the spacing in the first, as it does in every script.) None of it is compiled into the application's own scripts.

To run the Hub with your own version of the library, replace those two files in `node_modules/libheif-js`, or point `libheif-js` in `package.json` at your own package with the same two files, and build again.

HEVC is covered by patents in some countries. The license of this code is a copyright license and grants no right to patents held by others.
