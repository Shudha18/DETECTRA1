"""
Contradiction Service — detect potential contradictions between text pairs.

Uses LLM-based analysis with Ollama when available, falls back to 
basic heuristics.
"""
import logging
import re
from typing import Dict, List, Any, Optional

from .ollama_client import ollama_client

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are a careful document analysis assistant.
Compare the given statements and identify any contradictions.
Be precise — only flag actual factual contradictions, not differences in wording.
Return JSON with: has_contradictions (bool), contradictions_list (list of strings), confidence (float 0-1).
If uncertain, say has_contradictions: false."""


class ContradictionService:
    def __init__(self):
        pass

    def detect_contradictions(self, documents: List[Dict[str, Any]]) -> Dict[str, Any]:
        """
        Detect contradictions across multiple documents.
        Each document should have: {id, title, text}
        """
        if not documents or len(documents) < 2:
            return {
                'has_contradictions': False,
                'contradictions_list': [],
                'confidence': 1.0,
                'analyzed_pairs': 0,
            }

        all_contradictions = []
        pairs_analyzed = 0

        for i in range(len(documents)):
            for j in range(i + 1, len(documents)):
                result = self.compare_statements(
                    documents[i].get('text', ''),
                    documents[j].get('text', '')
                )
                if result.get('relation') == 'contradiction':
                    all_contradictions.append({
                        'doc1': documents[i].get('title', f'Document {i+1}'),
                        'doc2': documents[j].get('title', f'Document {j+1}'),
                        'description': result.get('description', 'Potential contradiction detected.'),
                    })
                pairs_analyzed += 1

        return {
            'has_contradictions': len(all_contradictions) > 0,
            'contradictions_list': all_contradictions,
            'confidence': 0.8 if all_contradictions else 1.0,
            'analyzed_pairs': pairs_analyzed,
        }

    def compare_statements(self, statement_a: str, statement_b: str) -> Dict[str, Any]:
        """Compare two statements for contradictions."""
        if not statement_a or not statement_b:
            return {'relation': 'neutral', 'confidence': 0.5, 'description': 'Insufficient content to compare.'}

        prompt = f"""Compare these two statements for factual contradictions:

Statement A: {statement_a[:1500]}

Statement B: {statement_b[:1500]}

Return JSON: {{"relation": "contradiction" or "agreement" or "neutral", "confidence": float, "description": "brief explanation"}}"""

        try:
            response = ollama_client.chat(prompt, system=SYSTEM_PROMPT, max_tokens=300)
            if response:
                import json
                cleaned = response.strip()
                if '```json' in cleaned:
                    cleaned = cleaned.split('```json')[1].split('```')[0]
                elif '```' in cleaned:
                    cleaned = cleaned.split('```')[1].split('```')[0]
                result = json.loads(cleaned.strip())
                return {
                    'relation': result.get('relation', 'neutral'),
                    'confidence': float(result.get('confidence', 0.5)),
                    'description': result.get('description', ''),
                }
        except Exception as e:
            logger.warning(f"LLM contradiction check failed, using heuristic: {e}")

        return self._heuristic_compare(statement_a, statement_b)

    def _heuristic_compare(self, text_a: str, text_b: str) -> Dict[str, Any]:
        """Basic heuristic comparison when LLM is unavailable."""
        numbers_a = set(re.findall(r'\b\d+\b', text_a))
        numbers_b = set(re.findall(r'\b\d+\b', text_b))
        
        dates_a = set(re.findall(r'\d{4}-\d{2}-\d{2}', text_a))
        dates_b = set(re.findall(r'\d{4}-\d{2}-\d{2}', text_b))

        if dates_a and dates_b and not dates_a.intersection(dates_b):
            return {
                'relation': 'neutral',
                'confidence': 0.3,
                'description': 'Different dates mentioned; potential inconsistency (requires manual review).',
            }

        return {'relation': 'neutral', 'confidence': 0.5, 'description': 'Automated analysis inconclusive; manual review recommended.'}

    def analyze_consistency(self, statements: List[str]) -> Dict[str, Any]:
        """Analyze consistency across a list of statements."""
        if not statements:
            return {'consistency_score': 1.0, 'flagged': [], 'total_pairs': 0}

        flagged = []
        total_pairs = 0

        for i in range(len(statements)):
            for j in range(i + 1, len(statements)):
                result = self.compare_statements(statements[i], statements[j])
                total_pairs += 1
                if result.get('relation') == 'contradiction':
                    flagged.append({
                        'pair': (i, j),
                        'confidence': result.get('confidence', 0),
                        'description': result.get('description', ''),
                    })

        score = 1.0 - (len(flagged) / max(total_pairs, 1))
        return {
            'consistency_score': max(0.0, score),
            'flagged': flagged,
            'total_pairs': total_pairs,
        }


contradiction_service = ContradictionService()
