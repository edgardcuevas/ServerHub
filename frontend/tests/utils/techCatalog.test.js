import { test } from "node:test";

import assert from "node:assert/strict";

import {
  categoriaPorId,
  detectarTecnologia
} from "../../src/utils/techCatalog.js";

test("detecta las categorias conocidas sin distinguir mayusculas", () => {

  assert.equal(
    detectarTecnologia("PostgreSQL 16").categoria,
    "database"
  );

  assert.equal(
    detectarTecnologia("Redis Server").categoria,
    "cache"
  );

  assert.equal(
    detectarTecnologia("nginx: worker").categoria,
    "web"
  );

  assert.equal(
    detectarTecnologia("node app.js").categoria,
    "runtime"
  );

  assert.equal(
    detectarTecnologia("dockerd").categoria,
    "container"
  );

  assert.equal(
    detectarTecnologia("pm2").categoria,
    "manager"
  );

});

test("la primera coincidencia del catalogo gana", () => {

  assert.equal(
    detectarTecnologia("apache2").categoria,
    "web"
  );

  assert.equal(
    detectarTecnologia("mysqld").categoria,
    "database"
  );

});

test("un nombre desconocido cae en generico con la etiqueta recibida", () => {

  const proceso =
    detectarTecnologia("programa-raro");

  assert.equal(proceso.categoria, "generic");

  assert.equal(proceso.etiqueta, "Proceso");

  const servicio =
    detectarTecnologia("servicio-raro", "Servicio");

  assert.equal(servicio.categoria, "generic");

  assert.equal(servicio.etiqueta, "Servicio");

});

test("un nombre vacio no rompe la deteccion", () => {

  assert.equal(
    detectarTecnologia("").categoria,
    "generic"
  );

  assert.equal(
    detectarTecnologia(null).categoria,
    "generic"
  );

});

test("categoriaPorId resuelve ids conocidos y deja generic por defecto", () => {

  assert.equal(categoriaPorId("postgresql"), "database");

  assert.equal(categoriaPorId("nodejs"), "runtime");

  assert.equal(categoriaPorId("desconocido"), "generic");

  assert.equal(categoriaPorId(undefined), "generic");

});
