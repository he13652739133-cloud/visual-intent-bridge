suppressPackageStartupMessages({
  library(jsonlite)
  library(xml2)
})

args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 3) {
  stop("Usage: Rscript replay_layout.R <source.svg> <visual-intent.json> <output.svg>")
}

source_svg <- normalizePath(args[[1]], mustWork = TRUE)
intent_json <- normalizePath(args[[2]], mustWork = TRUE)
output_svg <- args[[3]]

`%||%` <- function(a, b) {
  if (is.null(a)) b else a
}

intent <- jsonlite::fromJSON(intent_json, simplifyVector = FALSE)
if (is.null(intent$schema) || intent$schema != "visual-intent/v0.1") {
  stop("Unsupported Visual Intent schema: ", intent$schema %||% "<missing>")
}
if (is.null(intent$objects) || !length(intent$objects)) {
  stop("Visual Intent JSON has no objects")
}

ignored_root_tags <- c("defs", "title", "desc", "metadata")

fmt_num <- function(value) {
  format(as.numeric(value), digits = 12, trim = TRUE, scientific = FALSE)
}

fmt_matrix <- function(m) {
  vals <- vapply(c("a", "b", "c", "d", "e", "f"), function(k) as.numeric(m[[k]] %||% 0), numeric(1))
  vals[1] <- as.numeric(m[["a"]] %||% 1)
  vals[4] <- as.numeric(m[["d"]] %||% 1)
  paste0("matrix(", paste(vapply(vals, fmt_num, character(1)), collapse = " "), ")")
}

visual_children <- function(root) {
  children <- xml_children(root)
  children[!tolower(xml_name(children)) %in% ignored_root_tags]
}

find_by_source_id <- function(root, source_id) {
  if (is.null(source_id) || !nzchar(source_id)) return(NULL)
  matches <- xml_find_all(root, paste0(".//*[@id='", source_id, "']"))
  if (length(matches)) matches[[1]] else NULL
}

find_by_source_path <- function(root, source_path) {
  if (is.null(source_path) || !length(source_path)) return(NULL)
  node <- root
  for (raw_index in source_path) {
    index <- as.integer(raw_index) + 1L
    children <- xml_children(node)
    if (is.na(index) || index < 1L || index > length(children)) return(NULL)
    node <- children[[index]]
  }
  node
}

is_identity <- function(m) {
  isTRUE(all.equal(
    c(as.numeric(m$a %||% 1), as.numeric(m$b %||% 0), as.numeric(m$c %||% 0), as.numeric(m$d %||% 1), as.numeric(m$e %||% 0), as.numeric(m$f %||% 0)),
    c(1, 0, 0, 1, 0, 0),
    tolerance = 1e-9
  ))
}

apply_text_content <- function(node, object) {
  if (!isTRUE(object$textEdited) || is.null(object$textContent) || !identical(object$textMode, "text")) return(invisible(NULL))
  node_name <- tolower(xml_name(node))
  target <- NULL
  if (node_name == "text") {
    target <- node
  } else {
    text_nodes <- xml_find_all(node, ".//*[local-name()='text']")
    if (length(text_nodes) == 1) target <- text_nodes[[1]]
  }
  if (!is.null(target)) xml_text(target) <- as.character(object$textContent)
  invisible(NULL)
}

apply_style <- function(node, style) {
  if (is.null(style)) return(invisible(NULL))

  node_name <- tolower(xml_name(node))
  text_names <- c("text", "tspan")
  shape_names <- c("path", "rect", "circle", "ellipse", "polygon", "polyline", "line")

  text_nodes <- xml_find_all(node, ".//*[local-name()='text' or local-name()='tspan']")
  use_nodes <- xml_find_all(node, ".//*[local-name()='use']")
  shape_nodes <- xml_find_all(node, ".//*[local-name()='path' or local-name()='rect' or local-name()='circle' or local-name()='ellipse' or local-name()='polygon' or local-name()='polyline' or local-name()='line']")

  apply_text_attrs <- function(target) {
    if (!is.null(style$fontFamily)) xml_attr(target, "font-family") <- as.character(style$fontFamily)
    if (!is.null(style$fontSize)) xml_attr(target, "font-size") <- as.character(style$fontSize)
    if (!is.null(style$textColor)) xml_attr(target, "fill") <- as.character(style$textColor)
  }

  apply_shape_attrs <- function(target) {
    current_fill <- xml_attr(target, "fill")
    if (!is.null(style$fill) && (is.na(current_fill) || tolower(current_fill) != "none")) {
      xml_attr(target, "fill") <- as.character(style$fill)
    }
    if (!is.null(style$stroke)) xml_attr(target, "stroke") <- as.character(style$stroke)
    if (!is.null(style$strokeWidth)) xml_attr(target, "stroke-width") <- as.character(style$strokeWidth)
  }

  if (node_name %in% text_names) apply_text_attrs(node)
  if (length(text_nodes)) lapply(text_nodes, apply_text_attrs)
  if (!length(text_nodes) && length(use_nodes) && !is.null(style$textColor)) {
    xml_attr(node, "fill") <- as.character(style$textColor)
  }
  if (node_name %in% shape_names) apply_shape_attrs(node)
  if (length(shape_nodes)) lapply(shape_nodes, apply_shape_attrs)
  invisible(NULL)
}

circle_path <- function(bounds) {
  width <- as.numeric(bounds$width %||% 1)
  height <- as.numeric(bounds$height %||% 1)
  x <- as.numeric(bounds$x %||% 0)
  y <- as.numeric(bounds$y %||% 0)
  radius <- max(0.5, min(width, height) / 2)
  cx <- x + width / 2
  cy <- y + height / 2
  paste(
    "M", fmt_num(cx - radius), fmt_num(cy),
    "A", fmt_num(radius), fmt_num(radius), "0 1 0", fmt_num(cx + radius), fmt_num(cy),
    "A", fmt_num(radius), fmt_num(radius), "0 1 0", fmt_num(cx - radius), fmt_num(cy), "Z"
  )
}

apply_geometry <- function(node, geometry, bounds) {
  if (is.null(geometry) || is.null(geometry$type) || geometry$type != "circle") return(invisible(FALSE))
  node_name <- tolower(xml_name(node))
  candidates <- list()
  if (node_name %in% c("path", "rect")) {
    candidates <- list(node)
  } else {
    descendants <- xml_find_all(node, ".//*[local-name()='path' or local-name()='rect']")
    if (length(descendants) == 1) candidates <- list(descendants[[1]])
  }
  if (length(candidates) != 1) return(invisible(FALSE))
  shape <- candidates[[1]]
  shape_name <- tolower(xml_name(shape))
  width <- as.numeric(bounds$width %||% 1)
  height <- as.numeric(bounds$height %||% 1)
  x <- as.numeric(bounds$x %||% 0)
  y <- as.numeric(bounds$y %||% 0)
  size <- max(1, min(width, height))
  radius <- size / 2
  cx <- x + width / 2
  cy <- y + height / 2
  if (shape_name == "rect") {
    xml_attr(shape, "x") <- fmt_num(cx - radius)
    xml_attr(shape, "y") <- fmt_num(cy - radius)
    xml_attr(shape, "width") <- fmt_num(size)
    xml_attr(shape, "height") <- fmt_num(size)
    xml_attr(shape, "rx") <- fmt_num(radius)
    xml_attr(shape, "ry") <- fmt_num(radius)
  } else if (shape_name == "path") {
    xml_attr(shape, "d") <- circle_path(bounds)
  }
  xml_attr(shape, "data-vib-geometry") <- "circle"
  invisible(TRUE)
}

apply_layout <- function(node, object) {
  if (is.null(node)) return(FALSE)
  if (!is.null(object$matrix) && !is_identity(object$matrix)) {
    layout_transform <- fmt_matrix(object$matrix)
    old_transform <- xml_attr(node, "transform")
    xml_attr(node, "transform") <- if (is.na(old_transform) || !nzchar(old_transform)) {
      layout_transform
    } else {
      paste(layout_transform, old_transform)
    }
  }
  if (isTRUE(object$hidden)) xml_attr(node, "display") <- "none"
  if (isTRUE(object$locked)) xml_attr(node, "data-vib-locked") <- "true"
  if (!is.null(object$groupId)) xml_attr(node, "data-vib-group") <- object$groupId
  apply_geometry(node, object$geometry, object$bounds)
  apply_text_content(node, object)
  apply_style(node, object$style)
  xml_attr(node, "data-vib-object") <- object$id %||% ""
  TRUE
}

create_synthetic_node <- function(root, object) {
  spec <- object$synthetic
  if (is.null(spec) || is.null(spec$kind)) return(NULL)
  kind <- as.character(spec$kind)
  x <- as.numeric(spec$x %||% 0)
  y <- as.numeric(spec$y %||% 0)
  width <- as.numeric(spec$width %||% 120)
  height <- as.numeric(spec$height %||% 70)
  if (identical(kind, "text")) {
    node <- xml_add_child(root, "text", as.character(object$textContent %||% spec$text %||% "文本"))
    xml_attr(node, "x") <- as.character(x)
    xml_attr(node, "y") <- as.character(y)
    return(node)
  }
  if (identical(kind, "line")) {
    node <- xml_add_child(root, "line")
    xml_attr(node, "x1") <- as.character(x); xml_attr(node, "y1") <- as.character(y)
    xml_attr(node, "x2") <- as.character(x + width); xml_attr(node, "y2") <- as.character(y + height)
    return(node)
  }
  if (identical(kind, "arrow")) {
    node <- xml_add_child(root, "path")
    x2 <- x + width; y2 <- y + height
    angle <- atan2(y2 - y, x2 - x)
    head <- max(8, min(18, sqrt((x2 - x)^2 + (y2 - y)^2) * 0.12))
    left_x <- x2 - head * cos(angle - pi / 6); left_y <- y2 - head * sin(angle - pi / 6)
    right_x <- x2 - head * cos(angle + pi / 6); right_y <- y2 - head * sin(angle + pi / 6)
    xml_attr(node, "d") <- paste("M", x, y, "L", x2, y2, "M", x2, y2, "L", left_x, left_y, "M", x2, y2, "L", right_x, right_y)
    return(node)
  }

  group <- xml_add_child(root, "g")
  xml_attr(group, "data-vib-shape-with-text") <- "true"
  if (kind %in% c("rect", "round-rect")) {
    shape <- xml_add_child(group, "rect")
    xml_attr(shape, "x") <- as.character(x); xml_attr(shape, "y") <- as.character(y)
    xml_attr(shape, "width") <- as.character(width); xml_attr(shape, "height") <- as.character(height)
    if (identical(kind, "round-rect")) {
      radius <- min(width, height) * 0.18
      xml_attr(shape, "rx") <- as.character(radius); xml_attr(shape, "ry") <- as.character(radius)
    }
  } else if (identical(kind, "ellipse")) {
    shape <- xml_add_child(group, "ellipse")
    xml_attr(shape, "cx") <- as.character(x + width / 2); xml_attr(shape, "cy") <- as.character(y + height / 2)
    xml_attr(shape, "rx") <- as.character(width / 2); xml_attr(shape, "ry") <- as.character(height / 2)
  } else if (kind %in% c("triangle", "diamond")) {
    shape <- xml_add_child(group, "polygon")
    points <- if (identical(kind, "triangle")) {
      paste0(x + width / 2, ",", y, " ", x + width, ",", y + height, " ", x, ",", y + height)
    } else {
      paste0(x + width / 2, ",", y, " ", x + width, ",", y + height / 2, " ", x + width / 2, ",", y + height, " ", x, ",", y + height / 2)
    }
    xml_attr(shape, "points") <- points
  } else {
    xml_remove(group)
    return(NULL)
  }
  label <- xml_add_child(group, "text", as.character(object$textContent %||% spec$text %||% ""))
  xml_attr(label, "x") <- as.character(x + width / 2)
  xml_attr(label, "y") <- as.character(y + height / 2)
  xml_attr(label, "text-anchor") <- "middle"
  xml_attr(label, "dominant-baseline") <- "middle"
  xml_attr(label, "data-vib-shape-text") <- "true"
  group
}

doc <- read_xml(source_svg, options = "HUGE")
root <- xml_root(doc)
visual <- visual_children(root)
applied <- 0L
unmatched <- character()

for (object in intent$objects) {
  node <- find_by_source_path(root, object$sourcePath)
  if (is.null(node)) node <- find_by_source_id(root, object$sourceId)
  if (is.null(node)) {
    source_index <- as.integer(object$sourceIndex %||% NA_integer_) + 1L
    if (!is.na(source_index) && source_index >= 1L && source_index <= length(visual)) {
      node <- visual[[source_index]]
    }
  }
  if (is.null(node) && !is.null(object$synthetic)) node <- create_synthetic_node(root, object)
  if (is.null(node)) {
    unmatched <- c(unmatched, object$id %||% "<unknown>")
    next
  }
  if (apply_layout(node, object)) applied <- applied + 1L
}

dir.create(dirname(output_svg), recursive = TRUE, showWarnings = FALSE)
write_xml(doc, output_svg, options = "format")

cat("Visual Intent replay complete\n")
cat("source:", source_svg, "\n")
cat("intent:", intent_json, "\n")
cat("output:", normalizePath(output_svg, mustWork = FALSE), "\n")
cat("applied:", applied, "\n")
cat("unmatched:", length(unmatched), "\n")
if (length(unmatched)) cat("unmatched_ids:", paste(unmatched, collapse = ", "), "\n")
