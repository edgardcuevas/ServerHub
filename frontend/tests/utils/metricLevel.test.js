import { test } from "node:test";

import assert from "node:assert/strict";

import { levelClass } from "../../src/utils/metricLevel.js";

test("por debajo de 60 no pinta la barra de aviso", () => {

  assert.equal(levelClass(0), "");

  assert.equal(levelClass(59.9), "");

});

test("desde 60 y hasta 85 usa el nivel de aviso", () => {

  assert.equal(levelClass(60), "stat-card__bar-fill--warn");

  assert.equal(levelClass(84.9), "stat-card__bar-fill--warn");

});

test("desde 85 usa el nivel de peligro", () => {

  assert.equal(levelClass(85), "stat-card__bar-fill--danger");

  assert.equal(levelClass(100), "stat-card__bar-fill--danger");

});

test("los valores ausentes caen en el nivel normal", () => {

  assert.equal(levelClass(undefined), "");

  assert.equal(levelClass(null), "");

});
