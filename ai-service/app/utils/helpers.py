from typing import Any, Dict, List, Union


def format_confidence(score: float) -> float:
    """Clamp and round a confidence score to [0.0, 1.0]."""
    if score is None:
        return 0.0
    return round(max(0.0, min(1.0, float(score))), 4)


def truncate_text(text: str, max_length: int) -> str:
    """Truncate text to max_length, appending an ellipsis if truncated."""
    if not text:
        return ""
    if len(text) <= max_length:
        return text
    return text[: max_length - 3] + "..."


def parse_bbox(bbox_list: List[List[float]]) -> Dict[str, Any]:
    """Convert a raw four-point bbox into a normalised rectangle dict."""
    if not bbox_list:
        return {"x": 0, "y": 0, "width": 0, "height": 0}

    xs = [point[0] for point in bbox_list]
    ys = [point[1] for point in bbox_list]

    x = min(xs)
    y = min(ys)
    width = max(xs) - x
    height = max(ys) - y

    return {"x": x, "y": y, "width": width, "height": height, "points": bbox_list}


def calculate_stats(results_list: List[float]) -> Dict[str, Union[float, int]]:
    """Compute mean, min, max, and count from a list of numeric results."""
    if not results_list:
        return {"mean": 0.0, "min": 0.0, "max": 0.0, "count": 0}

    values = [float(v) for v in results_list]
    return {
        "mean": round(sum(values) / len(values), 4),
        "min": round(min(values), 4),
        "max": round(max(values), 4),
        "count": len(values),
    }
