(function () {
  "use strict";

  // EVENT SAFE MODE: set to true to turn the Round 1 animations back on.
  var FX_ENABLED = false;
  if (!FX_ENABLED) return;

  var player = document.body.classList.contains("round1-player");
  var host = document.body.classList.contains("round1-host");
  var shell = document.querySelector(".shell");
  var lotRoot = document.getElementById(player ? "current-package" : "package-docket");
  var awardPanel = player ? document.getElementById("award-panel") : null;
  var announcement = document.getElementById("announcement");
  var ticker = document.getElementById("round1-sales-ticker");
  var tickerTrack = ticker && ticker.querySelector(".sales-ticker-track");
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var seenSales = Object.create(null);
  var seenUnsoldLots = Object.create(null);
  var animatedTickerSales = Object.create(null);
  var recentSales = [];
  var priceValues = Object.create(null);
  var priceTargets = new WeakMap();
  var fxTextTargets = new WeakSet();
  var unsoldCards = new WeakMap();
  var rosterSnapshots = Object.create(null);
  var lastLot = "";
  var lastMarkup = "";
  var lastAnnouncement = announcement ? announcement.textContent : "";
  var lastHostAnnouncement = announcement
    ? [announcement.textContent, announcement.getAttribute("data-tone") || "", announcement.getAttribute("data-auth-rejected") || ""].join("\u0000")
    : "";
  var signInTimer = 0;
  var boxOpeningUntil = 0;
  var dropdownObserver;
  var rosterInitialized = false;
  var pendingAddTeam = false;
  var confirmingUnsold = false;
  var lastTickerMarkup = null;

  function isFxMutation(mutation) {
    var target = mutation.target;
    var element = target.nodeType === 1 ? target : target.parentElement;
    if (element && fxTextTargets.has(element)) return true;
    if (element && element.closest("[data-fx]")) return true;
    var changedNodes = Array.from(mutation.addedNodes).concat(Array.from(mutation.removedNodes));
    return changedNodes.length > 0 && changedNodes.every(function (node) {
      return node.nodeType === 1 && node.hasAttribute("data-fx");
    });
  }

  function containsOnlyFxMutations(mutations) {
    return mutations.length > 0 && mutations.every(isFxMutation);
  }

  function markFx(node) {
    node.setAttribute("data-fx", "");
    return node;
  }

  function writeFxText(node, value) {
    fxTextTargets.add(node);
    node.textContent = value;
    window.setTimeout(function () { fxTextTargets.delete(node); }, 0);
  }

  function getLotCard() {
    return player ? lotRoot.querySelector(".docket") : lotRoot;
  }

  function lotNumber(card) {
    var label = card && card.querySelector(".package-number");
    var match = label && label.textContent.match(/LOT\s+(\d+)/i);
    return match ? match[1] : "";
  }

  function cleanCardMarkup(card) {
    if (!card) return "";
    var copy = card.cloneNode(true);
    copy.querySelectorAll(".lot-card-exit, .round1-gavel, .round1-confetti, .sale-result-pop, .sold-stamp, .sold-shockwave, .unsold-ribbon").forEach(function (element) {
      element.remove();
    });
    copy.classList.remove("fx-unsold");
    return copy.innerHTML;
  }

  function addLotFlip(card, nextLot) {
    if (!lastLot || !nextLot || lastLot === nextLot || !lastMarkup) return;

    var overlay = document.createElement("div");
    overlay.className = "lot-card-exit";
    overlay.setAttribute("aria-hidden", "true");
    markFx(overlay);
    overlay.innerHTML = lastMarkup;
    if (player) {
      lotRoot.appendChild(overlay);
    } else {
      card.appendChild(overlay);
    }

    card.classList.remove("lot-card-enter");
    void card.offsetWidth;
    card.classList.add("lot-card-enter");
    window.setTimeout(function () {
      overlay.remove();
      card.classList.remove("lot-card-enter");
    }, 620);
  }

  function setupTilt(card) {
    if (!card || card.classList.contains("lot-card-tilt")) return;
    card.classList.add("lot-card-tilt");
    card.addEventListener("pointermove", function (event) {
      if (event.pointerType && event.pointerType !== "mouse") return;
      var rect = card.getBoundingClientRect();
      var x = (event.clientX - rect.left) / rect.width - .5;
      var y = (event.clientY - rect.top) / rect.height - .5;
      card.style.setProperty("--tilt-x", (-y * 12).toFixed(2) + "deg");
      card.style.setProperty("--tilt-y", (x * 12).toFixed(2) + "deg");
    });
    card.addEventListener("pointerleave", function () {
      card.style.setProperty("--tilt-x", "0deg");
      card.style.setProperty("--tilt-y", "0deg");
    });
  }

  function animatePrice(card, lot) {
    var price = card && card.querySelector(".package-price");
    if (!price || price.getAttribute("data-fx-animating")) return;
    var match = price.textContent.match(/([\d,]+)/);
    if (!match) return;
    var target = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(target)) return;
    var key = (player ? "player-" : "host-") + lot;
    var previous = priceValues[key];
    if (previous === undefined) {
      priceValues[key] = target;
      return;
    }
    if (previous === target || priceTargets.get(price) === target) return;
    priceValues[key] = target;
    priceTargets.set(price, target);
    if (reducedMotion) return;

    var suffix = price.textContent.replace(match[0], "").trim();
    var finalText = price.textContent;
    var start = performance.now();
    price.setAttribute("data-fx-animating", "1");
    function tick(now) {
      if (!price.isConnected || priceTargets.get(price) !== target) {
        price.removeAttribute("data-fx-animating");
        return;
      }
      var progress = Math.min(1, (now - start) / 800);
      var eased = 1 - Math.pow(1 - progress, 3);
      if (progress < 1) {
        writeFxText(price, Math.round(previous + (target - previous) * eased).toLocaleString("en") + (suffix ? " " + suffix : ""));
        window.requestAnimationFrame(tick);
      } else {
        writeFxText(price, finalText);
        price.removeAttribute("data-fx-animating");
      }
    }
    window.requestAnimationFrame(tick);
  }

  function syncLot() {
    var card = getLotCard();
    if (!card) {
      lastLot = "";
      lastMarkup = "";
      return;
    }
    var nextLot = lotNumber(card);
    var markup = cleanCardMarkup(card);
    if (nextLot && nextLot !== lastLot) addLotFlip(card, nextLot);
    if (nextLot) {
      lastLot = nextLot;
      lastMarkup = markup;
      setupTilt(card);
      animatePrice(card, nextLot);
      syncUnsold(card, nextLot);
    }
  }

  function syncUnsold(card, lot) {
    var status = card.querySelector(".package-status");
    var unsold = status && status.getAttribute("data-status") === "unsold";
    if (!unsold) {
      card.classList.remove("fx-unsold");
      unsoldCards.delete(card);
      var oldRibbon = card.querySelector(".unsold-ribbon");
      if (oldRibbon) oldRibbon.remove();
      var oldPrice = card.querySelector(".package-price.fx-unsold-price");
      if (oldPrice) oldPrice.classList.remove("fx-unsold-price");
      return;
    }

    card.classList.add("fx-unsold");
    var ribbon = card.querySelector(".unsold-ribbon");
    if (!ribbon) {
      ribbon = markFx(document.createElement("span"));
      ribbon.className = "unsold-ribbon";
      ribbon.setAttribute("aria-hidden", "true");
      ribbon.textContent = "UNSOLD";
      card.appendChild(ribbon);
    }
    var price = card.querySelector(".package-price");
    if (price && !price.classList.contains("fx-unsold-price")) price.classList.add("fx-unsold-price");

    var unsoldKey = lot + "-unsold";
    if (unsoldCards.get(card) !== lot) {
      unsoldCards.set(card, lot);
      card.classList.remove("fx-unsold-enter");
      void card.offsetWidth;
      card.classList.add("fx-unsold-enter");
      window.setTimeout(function () { card.classList.remove("fx-unsold-enter"); }, 540);
    }
    if (!seenUnsoldLots[unsoldKey]) {
      seenUnsoldLots[unsoldKey] = true;
      addToTicker("LOT " + lot + " · unsold");
    }
  }

  function makeSparkles(container) {
    var holder = document.createElement("div");
    holder.className = "round1-box-sparkles";
    for (var index = 0; index < 15; index += 1) {
      var sparkle = document.createElement("span");
      sparkle.style.left = (16 + index * 4.5) + "%";
      holder.appendChild(sparkle);
    }
    container.appendChild(holder);
  }

  function syncAwardBox() {
    if (!awardPanel) return;
    var copy = awardPanel.textContent || "";
    var boxMatch = copy.match(/Box\s+(\d+)\s+was awarded to your team/i);
    if (!boxMatch) {
      awardPanel.classList.remove("is-open");
      return;
    }

    var opened = awardPanel.querySelector(".inventory") !== null;
    var boxVisual = awardPanel.querySelector(".round1-box-visual");
    if (!boxVisual) {
      boxVisual = markFx(document.createElement("div"));
      boxVisual.className = "round1-box-visual";
      boxVisual.setAttribute("aria-hidden", "true");
      boxVisual.innerHTML =
        '<div class="round1-box-glow"></div><div class="round1-box-rays"></div>' +
        '<div class="round1-box-body"></div><div class="round1-box-lid"></div>' +
        '<div class="round1-box-lock"></div>';
      makeSparkles(boxVisual);
      var awardPrice = awardPanel.querySelector(".award-price");
      awardPanel.insertBefore(boxVisual, awardPrice || awardPanel.firstChild);
    }
    if (Date.now() < boxOpeningUntil) boxVisual.classList.add("is-opening");
    if (opened) {
      boxVisual.classList.add("is-open");
      awardPanel.classList.add("is-open");
      if (!awardPanel.querySelector(".round1-box-contents")) {
        var contents = markFx(document.createElement("div"));
        contents.className = "round1-box-contents";
        contents.textContent = "BOX " + boxMatch[1] + " · OPENED";
        var inventory = awardPanel.querySelector(".inventory");
        awardPanel.insertBefore(contents, inventory || null);
      }
    } else {
      awardPanel.classList.remove("is-open");
    }
  }

  function tickerMarkup() {
    if (!tickerTrack) return;
    var markupKey = recentSales.join("\u0000");
    if (markupKey === lastTickerMarkup) return;
    lastTickerMarkup = markupKey;
    tickerTrack.textContent = "";
    if (!recentSales.length) {
      ticker.hidden = true;
      return;
    }
    ticker.hidden = false;
    var countsToAnimate = Object.create(null);
    recentSales.forEach(function (sale) {
      var match = sale.match(/^(.*·\s*)([\d,]+)(\s+GC)$/);
      if (match && !animatedTickerSales[sale]) {
        countsToAnimate[sale] = match;
        animatedTickerSales[sale] = true;
      }
    });
    var repeated = recentSales.concat(recentSales, recentSales);
    repeated.forEach(function (sale) {
      var item = markFx(document.createElement("span"));
      var countParts = countsToAnimate[sale];
      item.textContent = countParts && !reducedMotion
        ? countParts[1] + "0" + countParts[3] + "  ●"
        : sale + "  ●";
      if (/·\s*unsold$/i.test(sale)) item.classList.add("is-unsold");
      tickerTrack.appendChild(item);
      if (countParts && !reducedMotion) {
        var amount = Number(countParts[2].replace(/,/g, ""));
        var started = performance.now();
        function countTicker(now) {
          if (!item.isConnected) return;
          var progress = Math.min(1, (now - started) / 800);
          var eased = 1 - Math.pow(1 - progress, 3);
          item.textContent = countParts[1] +
            Math.round(amount * eased).toLocaleString("en") + countParts[3] + "  ●";
          if (progress < 1) window.requestAnimationFrame(countTicker);
        }
        window.requestAnimationFrame(countTicker);
      }
    });
  }

  function ensureHostTicker() {
    if (ticker) return;
    ticker = document.createElement("aside");
    ticker.className = "sales-ticker";
    markFx(ticker);
    ticker.setAttribute("aria-label", "Recent auction sales");
    ticker.hidden = true;
    tickerTrack = document.createElement("span");
    tickerTrack.className = "sales-ticker-track";
    ticker.appendChild(tickerTrack);
    document.body.appendChild(ticker);
  }

  function addToTicker(text) {
    if (!text) return;
    ensureHostTicker();
    recentSales.unshift(text);
    recentSales = recentSales.slice(0, 5);
    tickerMarkup();
  }

  function playerSale(card) {
    if (!player || !awardPanel || !card) return null;
    var status = card.querySelector('.package-status[data-status="sold"]');
    var awardText = awardPanel.textContent || "";
    var awarded = awardText.match(/Box\s+(\d+)\s+was awarded to your team/i);
    var amountElement = awardPanel.querySelector(".award-price");
    var amount = amountElement && amountElement.textContent.match(/Final sale:\s*([\d,]+)\s+(GC)\b/i);
    var lot = lotNumber(card);
    if (!status || !awarded || !amount || awarded[1] !== lot) return null;
    return {
      key: lot + "-" + amount[1],
      lot: lot,
      team: document.getElementById("team-name").textContent.trim(),
      amount: Number(amount[1].replace(/,/g, "")),
      currency: amount[2]
    };
  }

  function hostSale(card) {
    if (!host || !card || !announcement || !/sale recorded/i.test(announcement.textContent)) return null;
    var status = card.querySelector('.package-status[data-status="sold"]');
    if (!status) return null;
    var lot = lotNumber(card);
    var announcementLot = announcement.textContent.match(/Sale recorded:\s*Box\s+(\d+)/i);
    if (announcementLot && announcementLot[1] !== lot) return null;
    var selected = document.querySelector("#sale-selected-chip .sale-chip");
    var team = selected ? selected.textContent.replace(/\s+·\s+#\d+\s*$/, "").trim() : "";
    var amountInput = document.getElementById("sale-amount");
    var amountValue = amountInput && amountInput.value.trim();
    var amount = amountValue ? Number(amountValue) : NaN;
    if (!team || !Number.isFinite(amount)) {
      var history = document.querySelector("#history-list .history-item");
      var summary = history ? history.textContent : "";
      var parsed = summary.match(/(?:Box|LOT)\s*#?\s*(\d+).*?(?:awarded to|sold to)\s+(.+?)\s+(?:for|at)\s+([\d,]+)/i);
      if (parsed) {
        lot = parsed[1];
        team = parsed[2].trim();
        amount = Number(parsed[3].replace(/,/g, ""));
      }
    }
    if (!lot) return null;
    return {
      key: lot + "-" + team + "-" + amount,
      lot: lot,
      team: team || "the winning team",
      amount: Number.isFinite(amount) ? amount : 0,
      currency: "GC"
    };
  }

  function addGavel(card) {
    var gavel = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    markFx(gavel);
    gavel.setAttribute("viewBox", "0 0 64 64");
    gavel.setAttribute("aria-hidden", "true");
    gavel.classList.add("round1-gavel");
    gavel.innerHTML = '<path d="m18 13 9-9 22 22-9 9zM8 28l9-9 18 18-9 9zM7 56l28-28 5 5-28 28z" fill="currentColor"/><path d="m28 49 8 8h20v-6H38l-5-5z" fill="currentColor"/>';
    card.appendChild(gavel);
    window.setTimeout(function () { gavel.remove(); }, 420);
  }

  function burstConfetti(card) {
    if (reducedMotion) return;
    var rect = card.getBoundingClientRect();
    var canvas = document.createElement("canvas");
    var scale = window.devicePixelRatio || 1;
    var context = canvas.getContext("2d");
    if (!context) return;
    canvas.className = "round1-confetti";
    markFx(canvas);
    canvas.width = Math.max(1, Math.round(rect.width * scale));
    canvas.height = Math.max(1, Math.round(rect.height * scale));
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    card.appendChild(canvas);
    context.scale(scale, scale);

    var particles = [];
    for (var index = 0; index < 40; index += 1) {
      particles.push({
        x: rect.width / 2,
        y: rect.height * .45,
        vx: (Math.random() - .5) * 9,
        vy: -2 - Math.random() * 7,
        size: 3 + Math.random() * 4,
        spin: Math.random() * Math.PI,
        color: index % 2 ? "#00C46A" : "#FFE135"
      });
    }
    var start = performance.now();
    function frame(now) {
      var age = now - start;
      context.clearRect(0, 0, rect.width, rect.height);
      particles.forEach(function (particle) {
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vy += .16;
        particle.spin += .12;
        context.save();
        context.globalAlpha = Math.max(0, 1 - age / 1200);
        context.translate(particle.x, particle.y);
        context.rotate(particle.spin);
        context.fillStyle = particle.color;
        context.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size * .72);
        context.restore();
      });
      if (age < 1200 && canvas.isConnected) {
        window.requestAnimationFrame(frame);
      } else {
        canvas.remove();
      }
    }
    window.requestAnimationFrame(frame);
  }

  function showSaleResult(card, sale) {
    if (!sale || !Number.isFinite(sale.amount)) return;
    var old = card.querySelector(".sale-result-pop");
    if (old) old.remove();
    var result = markFx(document.createElement("div"));
    result.className = "sale-result-pop";
    result.appendChild(document.createTextNode("Sold to " + sale.team + " for "));
    var amount = document.createElement("strong");
    amount.textContent = "0";
    result.appendChild(amount);
    result.appendChild(document.createTextNode(" " + sale.currency));
    card.appendChild(result);

    if (reducedMotion) {
      amount.textContent = sale.amount.toLocaleString("en");
      return;
    }

    var started = performance.now();
    function count(now) {
      if (!amount.isConnected) return;
      var progress = Math.min(1, (now - started) / 800);
      amount.textContent = Math.round(sale.amount * (1 - Math.pow(1 - progress, 3))).toLocaleString("en");
      if (progress < 1) window.requestAnimationFrame(count);
    }
    window.requestAnimationFrame(count);
  }

  function celebrate(card, sale) {
    if (!card || !sale || seenSales[sale.key]) return;
    seenSales[sale.key] = true;

    var stamp = card.querySelector(".sold-stamp");
    if (!stamp) {
      stamp = markFx(document.createElement("span"));
      stamp.className = "sold-stamp";
      stamp.setAttribute("aria-hidden", "true");
      stamp.textContent = "SOLD";
      card.appendChild(stamp);
    }
    stamp.classList.remove("fx-slam");
    void stamp.offsetWidth;
    stamp.classList.add("fx-slam");
    card.classList.add("fx-sold");
    card.classList.remove("fx-impact");
    void card.offsetWidth;
    card.classList.add("fx-impact");
    shell.classList.remove("round1-page-shake");
    void shell.offsetWidth;
    shell.classList.add("round1-page-shake");
    addGavel(card);
    burstConfetti(card);
    showSaleResult(card, sale);
    addToTicker("LOT " + sale.lot + " · " + sale.team + " · " + sale.amount.toLocaleString("en") + " GC");

    window.setTimeout(function () {
      shell.classList.remove("round1-page-shake");
      card.classList.remove("fx-impact");
    }, 500);
  }

  function syncSale() {
    var card = getLotCard();
    var sale = player ? playerSale(card) : hostSale(card);
    if (sale) celebrate(card, sale);
  }

  function syncPlayerTicker() {
    if (!player || !tickerTrack) return;
    tickerMarkup();
  }

  function syncPaddles(teamIds) {
    if (!host || !teamIds || !teamIds.length) return;
    teamIds.forEach(function (id) {
      var form = Array.from(document.querySelectorAll("#team-roster [data-team-name-form]")).filter(function (candidate) {
        return candidate.getAttribute("data-team-name-form") === id;
      })[0];
      var card = form && form.closest(".team-card");
      var paddle = card && card.querySelector(".team-num");
      if (paddle && !paddle.classList.contains("paddle-pop")) paddle.classList.add("paddle-pop");
    });
  }

  function syncDropdownOptions() {
    document.querySelectorAll(".team-results:not([hidden]) .team-option, .sale-dropdown:not([hidden]) .sale-option").forEach(function (option, index) {
      var delay = (index * 30) + "ms";
      if (option.style.animationDelay !== delay) option.style.animationDelay = delay;
    });
  }

  function syncFilterHighlight() {
    if (!host) return;
    var row = document.querySelector(".roster-filter-row");
    var active = row && row.querySelector('.filter-chip[aria-pressed="true"]');
    if (!row || !active) return;
    var highlight = row.querySelector(".round1-filter-highlight");
    if (!highlight) {
      highlight = markFx(document.createElement("span"));
      highlight.className = "round1-filter-highlight";
      highlight.setAttribute("aria-hidden", "true");
      row.insertBefore(highlight, row.firstChild);
    }
    highlight.style.width = active.offsetWidth + "px";
    highlight.style.transform = "translateX(" + active.offsetLeft + "px)";
  }

  function animateCodeChange(card, oldCode, newCode) {
    var code = card.querySelector(".team-code");
    if (!code || !newCode || code.getAttribute("data-fx-scrambling")) return;
    code.setAttribute("data-fx-scrambling", newCode);
    writeFxText(code, oldCode);
    code.classList.remove("fx-code-flip-in");
    code.classList.add("fx-code-flip-out");
    window.setTimeout(function () {
      if (!code.isConnected) return;
      code.classList.remove("fx-code-flip-out");
      code.classList.add("fx-code-flip-in");
      if (reducedMotion) {
        writeFxText(code, newCode);
        code.removeAttribute("data-fx-scrambling");
        return;
      }
      var characters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      var started = Date.now();
      var scramble = window.setInterval(function () {
        if (!code.isConnected || Date.now() - started >= 400) {
          window.clearInterval(scramble);
          if (code.isConnected) writeFxText(code, newCode);
          code.removeAttribute("data-fx-scrambling");
          return;
        }
        writeFxText(code, newCode.split("").map(function () {
          return characters[Math.floor(Math.random() * characters.length)];
        }).join(""));
      }, 45);
    }, reducedMotion ? 150 : 130);
  }

  function syncRoster() {
    if (!host || !roster) return;
    var rows = Array.from(roster.querySelectorAll(".team-card"));
    var addedIds = [];
    rows.forEach(function (card, index) {
      var form = card.querySelector("[data-team-name-form]");
      var id = form && form.getAttribute("data-team-name-form");
      if (!id) return;
      var nameInput = form.elements.teamName;
      var codeNode = card.querySelector(".team-code");
      var statusNode = card.querySelector(".status-pill");
      var next = {
        name: nameInput ? nameInput.value : "",
        code: codeNode ? (codeNode.getAttribute("data-fx-scrambling") || codeNode.textContent.trim()) : "",
        status: statusNode ? statusNode.className + "|" + statusNode.textContent.trim() : ""
      };
      var previous = rosterSnapshots[id];

      if (!previous && rosterInitialized) {
        card.classList.add("fx-row-enter");
        card.style.animationDelay = (index * 60) + "ms";
        window.setTimeout(function () { card.classList.remove("fx-row-enter"); }, 340 + index * 60);
      }
      if (!previous && rosterInitialized) {
        card.classList.add("fx-team-added");
        window.setTimeout(function () { card.classList.remove("fx-team-added"); }, 330);
        addedIds.push(id);
      } else if (previous) {
        if (previous.code !== next.code && next.code) animateCodeChange(card, previous.code, next.code);
        if (previous.name !== next.name) {
          var saveButton = form.querySelector('button[type="submit"]');
          if (saveButton) {
            saveButton.classList.add("fx-save-success");
            window.setTimeout(function () {
              saveButton.classList.remove("fx-save-success");
            }, 1200);
          }
          if (nameInput) {
            nameInput.classList.remove("fx-name-saved");
            void nameInput.offsetWidth;
            nameInput.classList.add("fx-name-saved");
          }
        }
        if (previous.status !== next.status && statusNode) {
          statusNode.classList.add("fx-status-change");
          window.setTimeout(function () {
            statusNode.classList.remove("fx-status-change");
          }, 520);
        }
      }
      rosterSnapshots[id] = next;
    });

    if (pendingAddTeam && addedIds.length) {
      var newCard = rows.filter(function (card) {
        var form = card.querySelector("[data-team-name-form]");
        return form && addedIds.indexOf(form.getAttribute("data-team-name-form")) !== -1;
      })[0];
      var input = newCard && newCard.querySelector(".team-name-form input");
      if (input) {
        input.classList.add("fx-name-focus");
        window.setTimeout(function () { input.classList.remove("fx-name-focus"); }, 1000);
      }
      pendingAddTeam = false;
    }
    rosterInitialized = true;
    syncPaddles(addedIds);
    syncFilterHighlight();
  }

  function setupUnsoldConfirmation() {
    if (!host) return;
    var button = document.getElementById("mark-unsold");
    if (!button) return;
    var backdrop = document.createElement("div");
    backdrop.className = "round1-unsold-backdrop";
    markFx(backdrop);
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", "Confirm package unsold");
    backdrop.hidden = true;
    backdrop.innerHTML =
      '<div class="round1-unsold-modal"><h2>Mark package unsold?</h2>' +
      '<p class="round1-unsold-message"></p><div class="modal-actions">' +
    '<button class="button secondary round1-unsold-cancel" type="button">Cancel</button>' +
    '<button class="button danger round1-unsold-confirm" type="button">Mark unsold</button></div></div>';
    document.body.appendChild(backdrop);

    var close = function (restoreFocus) {
      backdrop.hidden = true;
      if (restoreFocus) button.focus();
    };
    backdrop.querySelector(".round1-unsold-cancel").addEventListener("click", function () {
      close(true);
    });
    backdrop.querySelector(".round1-unsold-confirm").addEventListener("click", function () {
      close(false);
      confirmingUnsold = true;
      button.click();
      confirmingUnsold = false;
    });
    backdrop.addEventListener("click", function (event) {
      if (event.target === backdrop) close(true);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !backdrop.hidden) close(true);
      if (event.key === "Tab" && !backdrop.hidden) {
        var controls = Array.from(backdrop.querySelectorAll("button:not(:disabled)"));
        if (!controls.length) return;
        var first = controls[0];
        var last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
    document.addEventListener("click", function (event) {
      var target = event.target.closest("#mark-unsold");
      if (!target || confirmingUnsold) return;
      var card = getLotCard();
      var status = card && card.querySelector(".package-status");
      if (!status || status.getAttribute("data-status") !== "shown") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      var lot = lotNumber(card);
      backdrop.querySelector(".round1-unsold-message").textContent =
        "Mark LOT " + lot + " unsold? This will record the physical result.";
      backdrop.hidden = false;
      backdrop.querySelector(".round1-unsold-cancel").focus();
    }, true);
  }

  function setupSalePanelEffects() {
    if (!host) return;
    var form = document.getElementById("sale-form");
    var fields = form && Array.from(form.querySelectorAll(":scope > .field"));
    if (fields) fields.forEach(function (field, index) {
      field.classList.add("fx-sale-field");
      field.style.animationDelay = (index * 80) + "ms";
    });

    var amount = document.getElementById("sale-amount");
    var amountField = amount && amount.closest(".field");
    var teamValue = document.getElementById("sale-team");
    var selected = document.getElementById("sale-selected-chip");
    function syncAmount() {
      if (amountField) amountField.classList.toggle("fx-has-amount", !!amount.value.trim());
      if (form) form.classList.toggle("fx-sale-ready", !!(teamValue && teamValue.value && amount && amount.value.trim()));
    }
    if (amount) {
      amount.addEventListener("input", syncAmount);
      syncAmount();
    }
    if (selected) {
      new MutationObserver(function () {
        var chip = selected.querySelector(".sale-chip");
        if (chip && !selected.hidden) {
          chip.classList.remove("fx-chip-pop");
          void chip.offsetWidth;
          chip.classList.add("fx-chip-pop");
          if (amount) {
            amount.classList.remove("fx-next-ring");
            void amount.offsetWidth;
            amount.classList.add("fx-next-ring");
          }
        }
        syncAmount();
      }).observe(selected, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden"]
      });
    }

    var confirmModal = document.getElementById("sale-confirm-modal");
    if (confirmModal) {
      new MutationObserver(function () {
        confirmModal.classList.toggle("fx-modal-visible", !confirmModal.hidden);
      }).observe(confirmModal, { attributes: true, attributeFilter: ["hidden"] });
    }
  }

  function syncBoxOpened() {
    if (!awardPanel) return;
    awardPanel.classList.toggle("is-open", awardPanel.querySelector(".inventory") !== null);
    syncAwardBox();
  }

  function makeDoors() {
    var left = document.createElement("div");
    var right = document.createElement("div");
    markFx(left);
    markFx(right);
    left.className = "round1-door round1-door-left";
    right.className = "round1-door round1-door-right";
    left.setAttribute("aria-hidden", "true");
    right.setAttribute("aria-hidden", "true");
    document.body.append(left, right);
    window.setTimeout(function () {
      left.remove();
      right.remove();
    }, 760);
  }

  function announceSuccess() {
    var button = document.querySelector("#login-form button[type='submit']");
    if (button) {
      button.classList.remove("fx-loading");
      button.classList.add("fx-success");
      window.setTimeout(function () { button.classList.remove("fx-success"); }, 700);
    }
    var check = document.createElement("span");
    check.className = "round1-action-check";
    markFx(check);
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    document.body.appendChild(check);
    window.setTimeout(function () { check.remove(); }, 650);
    makeDoors();
    var title = document.querySelector(".brand-name");
    if (title) {
      title.classList.remove("neon-on");
      void title.offsetWidth;
      title.classList.add("neon-on");
    }
    var playerPanel = document.getElementById("player-panel");
    if (playerPanel) playerPanel.classList.add("round1-dashboard-reveal");
  }

  if (player) {
    var loginForm = document.getElementById("login-form");
    var loginPanel = document.getElementById("login-panel");
    if (loginForm) {
      loginForm.addEventListener("submit", function () {
        var button = loginForm.querySelector("button[type='submit']");
        if (!button) return;
        lastAnnouncement = "";
        loginPanel.classList.remove("fx-error");
        button.classList.remove("fx-success");
        button.classList.add("fx-loading");
        window.clearTimeout(signInTimer);
        signInTimer = window.setTimeout(function () { button.classList.remove("fx-loading"); }, 5000);
      }, true);
    }
    var signOutButton = document.getElementById("sign-out");
    if (signOutButton) {
      signOutButton.addEventListener("click", function () {
        var playerPanel = document.getElementById("player-panel");
        var title = document.querySelector(".brand-name");
        if (playerPanel) playerPanel.classList.remove("round1-dashboard-reveal");
        if (title) title.classList.remove("neon-on");
      }, true);
    }
    if (awardPanel) {
      awardPanel.addEventListener("click", function (event) {
        if (event.target.closest("#open-box")) {
          boxOpeningUntil = Date.now() + 1400;
          var visual = awardPanel.querySelector(".round1-box-visual");
          if (visual) {
            visual.classList.remove("is-opening");
            void visual.offsetWidth;
            visual.classList.add("is-opening");
          }
        }
      }, true);
    }
    if (announcement && loginPanel) {
      new MutationObserver(function () {
        var message = announcement.textContent;
        var tone = announcement.getAttribute("data-tone");
        if (message === lastAnnouncement) return;
        lastAnnouncement = message;
        window.clearTimeout(signInTimer);
        var button = loginForm && loginForm.querySelector("button[type='submit']");
        if (tone === "error") {
          if (button) button.classList.remove("fx-loading", "fx-success");
          loginPanel.classList.remove("fx-error");
          void loginPanel.offsetWidth;
          loginPanel.classList.add("fx-error");
        } else if (tone === "success" && /signed in/i.test(message)) {
          announceSuccess();
        }
      }).observe(announcement, { childList: true, characterData: true, attributes: true, attributeFilter: ["data-tone"] });
    }
  }

  if (host) ensureHostTicker();

  if (ticker) tickerMarkup();

  var lotObserver = new MutationObserver(function (mutations) {
    if (containsOnlyFxMutations(mutations)) return;
    syncLot();
    syncSale();
    syncPlayerTicker();
  });
  if (lotRoot) lotObserver.observe(lotRoot, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-status"]
  });

  if (awardPanel) {
    new MutationObserver(function (mutations) {
      if (containsOnlyFxMutations(mutations)) return;
      syncBoxOpened();
      syncSale();
      syncPlayerTicker();
    }).observe(awardPanel, { childList: true, subtree: true });
  }

  if (announcement) {
    new MutationObserver(function () {
      if (host) {
        var message = announcement.textContent;
        var tone = announcement.getAttribute("data-tone") || "";
        var rejected = announcement.getAttribute("data-auth-rejected") || "";
        var signature = [message, tone, rejected].join("\u0000");
        if (signature === lastHostAnnouncement) return;
        var messageChanged = message !== lastHostAnnouncement.split("\u0000")[0];
        lastHostAnnouncement = signature;
        if (tone === "error") {
          var authPanel = document.getElementById("host-auth-panel");
          var saleForm = document.getElementById("sale-form");
          if (authPanel && !authPanel.hidden) {
            if (rejected === "true") {
              authPanel.classList.remove("fx-error");
              void authPanel.offsetWidth;
              authPanel.classList.add("fx-error");
            }
          } else if (saleForm && messageChanged) {
            saleForm.classList.remove("fx-error");
            void saleForm.offsetWidth;
            saleForm.classList.add("fx-error");
            var invalidAmount = document.getElementById("sale-amount");
            var errorText = document.getElementById("sale-team-results");
            if (invalidAmount) {
              invalidAmount.classList.remove("fx-validation-shake");
              void invalidAmount.offsetWidth;
              invalidAmount.classList.add("fx-validation-shake");
            }
            if (errorText) {
              errorText.classList.remove("fx-error-visible");
              void errorText.offsetWidth;
              errorText.classList.add("fx-error-visible");
            }
          }
        }
        if (messageChanged && /sale recorded|marked unsold/i.test(message)) {
          var resultPanel = document.getElementById("sale-form");
          var resultFields = resultPanel && resultPanel.querySelectorAll(".field");
          var resultBox = resultPanel && resultPanel.closest(".panel");
          if (resultBox) {
            resultBox.classList.remove("fx-result-flash");
            void resultBox.offsetWidth;
            resultBox.classList.add("fx-result-flash");
            window.setTimeout(function () { resultBox.classList.remove("fx-result-flash"); }, 700);
          }
          if (resultFields) resultFields.forEach(function (field, index) {
            field.classList.add("fx-fields-clear");
            field.style.animationDelay = (index * 45) + "ms";
            window.setTimeout(function () { field.classList.remove("fx-fields-clear"); }, 500);
          });
        }
        syncSale();
        if (messageChanged && /sale recorded|marked unsold/i.test(message)) tickerMarkup();
      }
    }).observe(announcement, { childList: true, characterData: true, attributes: true, attributeFilter: ["data-tone", "data-auth-rejected"] });
  }

  var roster = document.getElementById("team-roster");
  if (roster) {
    new MutationObserver(function (mutations) {
      if (containsOnlyFxMutations(mutations)) return;
      syncRoster();
    }).observe(roster, { childList: true, subtree: true });
    syncRoster();
  }

  var dropdownRoot = document.getElementById(player ? "team-combobox" : "sale-combobox");
  if (dropdownRoot) {
    dropdownObserver = new MutationObserver(syncDropdownOptions);
    dropdownObserver.observe(dropdownRoot, { childList: true, subtree: true });
    syncDropdownOptions();
  }

  if (host) {
    var addTeamButton = document.getElementById("add-team");
    if (addTeamButton) addTeamButton.addEventListener("click", function () {
      pendingAddTeam = true;
    }, true);

    document.addEventListener("click", function (event) {
      var deleteButton = event.target.closest("[data-delete-team]");
      if (!deleteButton || deleteButton.disabled) return;
      var card = deleteButton.closest(".team-card");
      if (!card) return;
      card.classList.add("fx-row-delete");
      window.setTimeout(function () {
        if (card.isConnected) card.classList.remove("fx-row-delete");
      }, 320);
    }, true);

    var filterRow = document.querySelector(".roster-filter-row");
    if (filterRow) {
      filterRow.addEventListener("click", function () {
        window.requestAnimationFrame(syncFilterHighlight);
      });
    }

    setupUnsoldConfirmation();
    setupSalePanelEffects();
    window.addEventListener("resize", syncFilterHighlight);
    syncFilterHighlight();
  }

  document.addEventListener("click", function (event) {
    var copyButton = event.target.closest(".copy-code-btn");
    if (!copyButton) return;
    copyButton.classList.add("is-copied");
    var codeBadge = copyButton.closest(".code-badge-wrap");
    if (codeBadge) {
      codeBadge.classList.remove("fx-copy-pulse");
      void codeBadge.offsetWidth;
      codeBadge.classList.add("fx-copy-pulse");
      window.setTimeout(function () { codeBadge.classList.remove("fx-copy-pulse"); }, 360);
    }
    window.setTimeout(function () { copyButton.classList.remove("is-copied"); }, 1500);
  });

  syncLot();
  syncBoxOpened();
  syncPlayerTicker();
})();
