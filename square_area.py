def square_area(side: float) -> float:
    """Calcola l'area di un quadrato dato il lato.

    Args:
        side: La lunghezza del lato del quadrato.

    Returns:
        L'area del quadrato.

    Raises:
        ValueError: Se il lato è negativo.
    """
    if side < 0:
        raise ValueError("Il lato non può essere negativo.")
    return side ** 2


if __name__ == "__main__":
    side = float(input("Inserisci la lunghezza del lato del quadrato: "))
    area = square_area(side)
    print(f"L'area del quadrato con lato {side} è: {area}")
